import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import {
  ACCESSORIES,
  COLLECTIBLE_IDS,
  DIFFICULTY_MODES,
  DIFFICULTIES,
  computeUnlocked,
  defaultCharacter,
  locationForRound,
  nextDifficultyFor,
  normalizeCharacter,
  pickCategory,
  spawnPosition,
} from './catalog.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '..', 'dist');

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 5;
const MAX_NAME_LENGTH = 24;
const MAX_ANSWER_LENGTH = 1200;
const MAX_PLAYERS = 40;

class HttpError extends Error {
  constructor(status, message, code = undefined) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function randomCode(length = CODE_LENGTH) {
  const bytes = crypto.randomBytes(length);
  let code = '';
  for (let i = 0; i < length; i += 1) code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return code;
}

function normalizeCode(raw) {
  return String(raw ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
}

function cleanName(raw) {
  const name = String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH);
  if (name.length < 1) throw new HttpError(400, 'Please enter your name.');
  return name;
}

function clampScore(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.max(0, Math.min(100, Math.round(number)));
}

function clampNumber(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, number));
}

function round3(value) {
  return Math.round(value * 1000) / 1000;
}

/** Serializes state transitions per room so double clicks cannot start or reveal a round twice. */
const chains = new Map();
function withLock(key, fn) {
  const previous = chains.get(key) || Promise.resolve();
  const run = previous.then(fn, fn);
  const settled = run.then(
    () => {},
    () => {},
  );
  chains.set(key, settled);
  settled.finally(() => {
    if (chains.get(key) === settled) chains.delete(key);
  });
  return run;
}

function isExpired(room) {
  if (room.status !== 'question' || !room.questionStartedAt) return false;
  const limit = Number(room.question?.timeLimitSec || 120);
  const started = new Date(room.questionStartedAt).getTime();
  if (!Number.isFinite(started)) return false;
  return Date.now() - started > limit * 1000 + 500;
}

export function createApp({ store, ai, storeWarnings = [] }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '32kb' }));

  // Ephemeral world presence (character position/heading/animation) — in-memory, short TTL.
  const presences = new Map();
  const PRESENCE_TTL_MS = 45000;
  const PRESENCE_ANIMS = new Set(['idle', 'walk', 'run', 'jump']);

  function presenceMap(code) {
    let map = presences.get(code);
    if (!map) {
      map = new Map();
      presences.set(code, map);
    }
    return map;
  }

  function readPresence(code, player, index, total) {
    const entry = presenceMap(code).get(player.id);
    if (entry && Date.now() - entry.at < PRESENCE_TTL_MS) {
      return {
        x: entry.x,
        y: entry.y,
        z: entry.z,
        heading: entry.heading,
        anim: entry.anim,
        online: true,
        at: entry.at,
      };
    }
    const spawn = spawnPosition(index, total);
    return { ...spawn, heading: 0, anim: 'idle', online: false, at: null };
  }

  async function presencePayload(room, players) {
    return {
      room: {
        status: room.status,
        roundNumber: room.roundNumber,
        ended: Boolean(room.ended),
        challengeLocation: room.challengeLocation ?? 0,
      },
      players: players.map((player, index) => ({
        id: player.id,
        presence: readPresence(room.code, player, index, players.length),
      })),
      serverTime: Date.now(),
    };
  }

  const mode = () => ({
    ai: Boolean(ai.enabled),
    aiModel: ai.enabled ? ai.model : null,
    store: store.kind,
    warnings: [
      ...storeWarnings,
      ...(ai.enabled
        ? []
        : [
            'OpenAI key is not configured: challenges and 0-100 scoring come from the offline practice engine.',
          ]),
    ],
  });

  function roomView(room) {
    return {
      code: room.code,
      status: room.status,
      roundNumber: room.roundNumber,
      category: room.category,
      hostPlayerId: room.hostPlayerId,
      question: room.status === 'lobby' ? null : room.question,
      questionStartedAt: room.status === 'question' ? room.questionStartedAt : null,
      scoringSource: room.scoringSource,
      difficultyMode: room.difficultyMode || 'adaptive',
      currentDifficulty: room.currentDifficulty || 'medium',
      challengeLocation: room.challengeLocation ?? 0,
      ended: Boolean(room.ended),
      endedAt: room.endedAt ?? null,
      finalWinner: room.finalWinner ?? null,
      createdAt: room.createdAt,
    };
  }

  async function requirePlayer(req, room) {
    const playerId = String(req.get('x-player-id') || '').trim();
    const token = String(req.get('x-player-token') || '').trim();
    if (!playerId || !token) throw new HttpError(401, 'Player credentials missing. Rejoin the room.');
    const player = await store.getPlayer(playerId);
    if (!player || player.roomCode !== room.code || player.token !== token) {
      throw new HttpError(403, 'Your player credentials are not valid for this room.');
    }
    return player;
  }

  async function requireHost(req, room) {
    const player = await requirePlayer(req, room);
    if (player.id !== room.hostPlayerId || room.hostPlayerId == null) {
      throw new HttpError(403, 'Only the room host can do that.');
    }
    return player;
  }

  /** Judges every submitted answer, stores scores and flips the room to `revealing`. Caller holds the room lock. */
  async function revealLocked(room) {
    const players = await store.listPlayers(room.code);
    const answers = await store.listAnswers(room.code, room.roundNumber);
    const answerByPlayer = new Map(answers.map((answer) => [answer.playerId, answer]));

    const submissions = players
      .filter((player) => answerByPlayer.has(player.id))
      .map((player) => ({
        playerId: player.id,
        name: player.name,
        answer: String(answerByPlayer.get(player.id).answer ?? '').trim(),
      }))
      .filter((submission) => submission.answer.length > 0);

    let scoringSource = 'none';
    const evaluationByPlayer = new Map();
    if (submissions.length > 0) {
      try {
        const result = await ai.evaluateAnswers({ challenge: room.question, submissions });
        scoringSource = result.source || 'unknown';
        for (const evaluation of result.evaluations || []) {
          evaluationByPlayer.set(evaluation.playerId, evaluation);
        }
      } catch (error) {
        console.warn(`[turmester] evaluation step failed: ${error.message}`);
        scoringSource = 'fallback';
      }
    }

    // Every player who was in the room when the round closed gets a scored result; submitters get their
    // AI score/feedback, others get a zero so the round summary and rounds-played stay consistent.
    const roundScores = [];
    const scoreByPlayer = new Map();
    let best = -1;
    for (const player of players) {
      const answerRow = answerByPlayer.get(player.id);
      let score = 0;
      if (answerRow) {
        const evaluation = evaluationByPlayer.get(player.id) || {
          score: 0,
          feedback: 'No evaluation was returned for this answer.',
        };
        score = clampScore(evaluation.score);
        const feedback =
          String(evaluation.feedback ?? '')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 240) || 'Scored by the game master.';
        await store.updateAnswer(answerRow.id, { score, feedback });
        roundScores.push(score);
        if (score > best) best = score;
      }
      scoreByPlayer.set(player.id, score);
      await store.updatePlayer(player.id, {
        score: (player.score || 0) + score,
        roundsPlayed: (player.roundsPlayed || 0) + 1,
      });
    }

    // Round winners: submitters tied for the best score (only when somebody scored above zero).
    if (best > 0) {
      for (const player of players) {
        if (!answerByPlayer.has(player.id)) continue;
        if (scoreByPlayer.get(player.id) !== best) continue;
        const fresh = await store.getPlayer(player.id);
        await store.updatePlayer(player.id, { roundsWon: (fresh?.roundsWon || 0) + 1 });
      }
    }

    const lastRoundAverage = roundScores.length
      ? Math.round(roundScores.reduce((sum, value) => sum + value, 0) / roundScores.length)
      : null;

    await store.updateRoom(room.code, {
      status: 'revealing',
      scoringSource,
      lastRoundAverage,
      updatedAt: new Date().toISOString(),
    });
  }

  async function buildState(room, viewer) {
    const players = await store.listPlayers(room.code);
    const answers =
      room.roundNumber > 0 ? await store.listAnswers(room.code, room.roundNumber) : [];
    const answerByPlayer = new Map(answers.map((answer) => [answer.playerId, answer]));
    const revealing = room.status === 'revealing';

    const publicPlayers = players.map((player, index) => {
      const presence = readPresence(room.code, player, index, players.length);
      const unlocked = computeUnlocked(player);
      const character = normalizeCharacter(player.character, unlocked);
      return {
        id: player.id,
        name: player.name,
        score: player.score,
        roundsPlayed: player.roundsPlayed,
        roundsWon: player.roundsWon || 0,
        isHost: player.id === room.hostPlayerId,
        answered: answerByPlayer.has(player.id),
        character,
        collectibles: Array.isArray(player.collectibles) ? player.collectibles : [],
        unlocked,
        presence,
      };
    });

    const leaderboard = [...publicPlayers].sort(
      (a, b) =>
        b.score - a.score ||
        b.roundsWon - a.roundsWon ||
        b.roundsPlayed - a.roundsPlayed ||
        a.name.localeCompare(b.name),
    );
    leaderboard.forEach((player, index) => {
      player.rank = index + 1;
    });

    const me = viewer ? players.find((player) => player.id === viewer.id) : null;
    const myRow = viewer ? answerByPlayer.get(viewer.id) : null;
    const mePublic = me ? publicPlayers.find((player) => player.id === me.id) : null;

    const topScore = answers.reduce((max, row) => Math.max(max, clampScore(row.score ?? 0)), 0);
    const winners =
      topScore > 0
        ? answers
            .filter((row) => clampScore(row.score ?? 0) === topScore)
            .map((row) => row.playerId)
        : [];

    return {
      room: roomView(room),
      you: me
        ? {
            id: me.id,
            name: me.name,
            isHost: me.id === room.hostPlayerId,
            score: me.score,
            roundsPlayed: me.roundsPlayed,
            roundsWon: me.roundsWon || 0,
            answered: Boolean(myRow),
            character: mePublic.character,
            collectibles: mePublic.collectibles,
            unlocked: mePublic.unlocked,
            presence: mePublic.presence,
            rank: mePublic.rank,
          }
        : null,
      players: publicPlayers,
      leaderboard,
      myAnswer: myRow
        ? {
            answer: myRow.answer,
            score: revealing ? myRow.score : null,
            feedback: revealing ? myRow.feedback : null,
          }
        : null,
      reveal: revealing
        ? {
            roundNumber: room.roundNumber,
            scoringSource: room.scoringSource || 'unknown',
            winners,
            category: room.question?.category || room.category || null,
            difficulty: room.question?.difficulty || null,
            guidance: room.question?.guidance || null,
            nextDifficulty:
              room.difficultyMode === 'adaptive'
                ? nextDifficultyFor(room.currentDifficulty || 'medium', room.lastRoundAverage ?? null)
                : room.difficultyMode || 'medium',
            answers: players
              .map((player) => {
                const row = answerByPlayer.get(player.id);
                return {
                  playerId: player.id,
                  name: player.name,
                  answer: row ? row.answer : '',
                  score: row ? clampScore(row.score ?? 0) : 0,
                  feedback: row
                    ? row.feedback || 'Scored by the game master.'
                    : 'No answer was submitted this round.',
                  winner: Boolean(row) && winners.includes(player.id),
                };
              })
              .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)),
          }
        : null,
      mode: mode(),
    };
  }

  async function maybeExpire(code) {
    const room = await store.getRoom(code);
    if (!room || !isExpired(room)) return;
    await withLock(code, async () => {
      const fresh = await store.getRoom(code);
      if (fresh && fresh.status === 'question' && isExpired(fresh)) {
        await revealLocked(fresh);
      }
    });
  }

  // ---- API -------------------------------------------------------------

  app.get('/api/health', (req, res) => {
    res.json({ ok: true, ...mode() });
  });

  app.post('/api/rooms', async (req, res) => {
    const name = cleanName(req.body?.name);
    const requestedMode = DIFFICULTY_MODES.includes(req.body?.difficultyMode)
      ? req.body.difficultyMode
      : 'adaptive';
    const created = await withLock('__new_room__', async () => {
      let code = null;
      for (let attempt = 0; attempt < 10; attempt += 1) {
        const candidate = randomCode();
        const existing = await store.getRoom(candidate);
        if (!existing) {
          code = candidate;
          break;
        }
      }
      if (!code) throw new HttpError(503, 'Could not allocate a room code. Please try again.');

      const now = new Date().toISOString();
      const host = {
        id: crypto.randomUUID(),
        roomCode: code,
        name,
        token: crypto.randomBytes(24).toString('hex'),
        isHost: true,
        score: 0,
        roundsPlayed: 0,
        roundsWon: 0,
        character: defaultCharacter(),
        collectibles: [],
        joinedAt: now,
      };
      const room = {
        code,
        status: 'lobby',
        roundNumber: 0,
        category: null,
        question: null,
        questionStartedAt: null,
        hostPlayerId: host.id,
        scoringSource: null,
        difficultyMode: requestedMode,
        currentDifficulty: requestedMode === 'adaptive' ? 'medium' : requestedMode,
        categoriesUsed: [],
        usedTitles: [],
        challengeLocation: 0,
        lastRoundAverage: null,
        ended: false,
        endedAt: null,
        finalWinner: null,
        createdAt: now,
        updatedAt: now,
      };
      await store.createRoom(room, host);
      return { room, host };
    });

    const state = await buildState(created.room, created.host);
    res.status(201).json({
      code: created.room.code,
      playerId: created.host.id,
      token: created.host.token,
      state,
    });
  });

  app.post('/api/rooms/:code/join', async (req, res) => {
    const code = normalizeCode(req.params.code);
    const name = cleanName(req.body?.name);
    const joined = await withLock(code, async () => {
      const room = await store.getRoom(code);
      if (!room) throw new HttpError(404, 'Room not found. Check the code and try again.');
      if (room.ended) throw new HttpError(409, 'This game has already ended.');
      const players = await store.listPlayers(code);
      if (players.length >= MAX_PLAYERS) {
        throw new HttpError(409, `This room is full (${MAX_PLAYERS} players max).`);
      }
      if (players.some((player) => player.name.toLowerCase() === name.toLowerCase())) {
        throw new HttpError(409, `The name "${name}" is already taken in this room. Try another one.`);
      }
      const player = {
        id: crypto.randomUUID(),
        roomCode: code,
        name,
        token: crypto.randomBytes(24).toString('hex'),
        isHost: false,
        score: 0,
        roundsPlayed: 0,
        roundsWon: 0,
        character: defaultCharacter(),
        collectibles: [],
        joinedAt: new Date().toISOString(),
      };
      await store.addPlayer(player);
      return { room, player };
    });

    const state = await buildState(joined.room, joined.player);
    res.status(201).json({
      code,
      playerId: joined.player.id,
      token: joined.player.token,
      state,
    });
  });

  app.get('/api/rooms/:code/state', async (req, res) => {
    const code = normalizeCode(req.params.code);
    await maybeExpire(code);
    const room = await store.getRoom(code);
    if (!room) throw new HttpError(404, 'Room not found.');
    const viewer = await requirePlayer(req, room);
    res.json(await buildState(room, viewer));
  });

  app.post('/api/rooms/:code/rounds/next', async (req, res) => {
    const code = normalizeCode(req.params.code);
    await maybeExpire(code);
    const room = await store.getRoom(code);
    if (!room) throw new HttpError(404, 'Room not found.');
    const host = await requireHost(req, room);

    const updated = await withLock(code, async () => {
      const fresh = await store.getRoom(code);
      if (!fresh) throw new HttpError(404, 'Room not found.');
      if (fresh.ended) {
        throw new HttpError(409, 'This game has ended. Create a new room to play again.');
      }
      if (fresh.status === 'question') throw new HttpError(409, 'A round is already in progress.');
      const roundNumber = fresh.roundNumber + 1;
      const modePref = fresh.difficultyMode || 'adaptive';
      const difficulty =
        modePref === 'adaptive'
          ? nextDifficultyFor(fresh.currentDifficulty || 'medium', fresh.lastRoundAverage ?? null)
          : modePref;
      const category = pickCategory(fresh.categoriesUsed || []);
      const avoidTitles = (fresh.usedTitles || []).slice(-12);
      const challenge = await ai.generateChallenge({
        roundNumber,
        previousTitle: fresh.question?.title || null,
        avoidTitles,
        category,
        difficulty,
      });
      await store.updateRoom(code, {
        status: 'question',
        roundNumber,
        category: challenge.category,
        question: challenge,
        questionStartedAt: new Date().toISOString(),
        scoringSource: null,
        currentDifficulty: difficulty,
        categoriesUsed: [...(fresh.categoriesUsed || []), challenge.category],
        usedTitles: [...(fresh.usedTitles || []), challenge.title].slice(-40),
        challengeLocation: locationForRound(roundNumber),
        updatedAt: new Date().toISOString(),
      });
      return store.getRoom(code);
    });

    res.json(await buildState(updated, host));
  });

  app.post('/api/rooms/:code/answer', async (req, res) => {
    const code = normalizeCode(req.params.code);
    await maybeExpire(code);
    const room = await store.getRoom(code);
    if (!room) throw new HttpError(404, 'Room not found.');
    await requirePlayer(req, room);
    const answer = String(req.body?.answer ?? '').trim().slice(0, MAX_ANSWER_LENGTH);
    if (!answer) throw new HttpError(400, 'Write an answer before submitting.');

    let late = false;
    const updated = await withLock(code, async () => {
      const fresh = await store.getRoom(code);
      if (!fresh) throw new HttpError(404, 'Room not found.');
      if (fresh.ended) throw new HttpError(409, 'This game has ended.');
      if (fresh.status !== 'question') {
        throw new HttpError(409, 'This round is not accepting answers right now.');
      }
      // Timer check inside the lock: a late answer must never be scored after time is up.
      const limitMs = Number(fresh.question?.timeLimitSec || 0) * 1000;
      const startedAt = fresh.questionStartedAt ? Date.parse(fresh.questionStartedAt) : NaN;
      if (limitMs > 0 && Number.isFinite(startedAt) && Date.now() - startedAt > limitMs) {
        await revealLocked(fresh);
        late = true;
        return store.getRoom(code);
      }
      const player = await requirePlayer(req, fresh);
      await store.saveAnswer(fresh.code, fresh.roundNumber, player.id, answer);

      const players = await store.listPlayers(fresh.code);
      const answers = await store.listAnswers(fresh.code, fresh.roundNumber);
      if (answers.length >= players.length) {
        await revealLocked(fresh);
      }
      return store.getRoom(code);
    });

    if (late) throw new HttpError(409, "Time's up! The round has been revealed — wait for the next challenge.");
    const viewer = await requirePlayer(req, updated);
    res.json(await buildState(updated, viewer));
  });

  app.post('/api/rooms/:code/reveal', async (req, res) => {
    const code = normalizeCode(req.params.code);
    const room = await store.getRoom(code);
    if (!room) throw new HttpError(404, 'Room not found.');
    const host = await requireHost(req, room);

    const updated = await withLock(code, async () => {
      const fresh = await store.getRoom(code);
      if (!fresh) throw new HttpError(404, 'Room not found.');
      if (fresh.status !== 'question') throw new HttpError(409, 'There is no question to reveal.');
      await revealLocked(fresh);
      return store.getRoom(code);
    });

    res.json(await buildState(updated, host));
  });

  app.post('/api/rooms/:code/end', async (req, res) => {
    const code = normalizeCode(req.params.code);
    const room = await store.getRoom(code);
    if (!room) throw new HttpError(404, 'Room not found.');
    await requireHost(req, room);

    await withLock(code, async () => {
      const fresh = await store.getRoom(code);
      if (!fresh) throw new HttpError(404, 'Room not found.');
      if (fresh.ended) return;
      if (fresh.status === 'question') await revealLocked(fresh);
      const current = await store.getRoom(code);
      const players = await store.listPlayers(code);
      const ranked = [...players].sort(
        (a, b) =>
          b.score - a.score ||
          (b.roundsWon || 0) - (a.roundsWon || 0) ||
          a.name.localeCompare(b.name),
      );
      const top = ranked[0];
      const finalWinner = top
        ? {
            playerId: top.id,
            name: top.name,
            score: top.score,
            roundsWon: top.roundsWon || 0,
            players: players.length,
            roundsPlayed: current.roundNumber,
          }
        : null;
      await store.updateRoom(code, {
        ended: true,
        endedAt: new Date().toISOString(),
        finalWinner,
        updatedAt: new Date().toISOString(),
      });
    });

    const updated = await store.getRoom(code);
    const viewer = await requirePlayer(req, updated);
    res.json(await buildState(updated, viewer));
  });

  app.post('/api/rooms/:code/character', async (req, res) => {
    const code = normalizeCode(req.params.code);
    const room = await store.getRoom(code);
    if (!room) throw new HttpError(404, 'Room not found.');
    const player = await requirePlayer(req, room);
    const unlocked = computeUnlocked(player);
    const current = normalizeCharacter(player.character, unlocked);
    const outfit = req.body?.outfit ?? current.outfit;
    const accessory = req.body?.accessory ?? current.accessory;
    if (!unlocked.outfits.includes(outfit)) {
      throw new HttpError(403, 'That outfit is still locked. Win rounds or score points to unlock it.');
    }
    if (accessory !== 'none' && !unlocked.accessories.includes(accessory)) {
      throw new HttpError(403, 'That accessory is still locked. Win rounds or collect hidden treasures to unlock it.');
    }
    if (accessory !== 'none' && !ACCESSORIES.includes(accessory)) {
      throw new HttpError(400, 'Unknown accessory.');
    }
    const updated = await store.updatePlayer(player.id, {
      character: { outfit, accessory },
    });
    res.json(await buildState(room, updated));
  });

  app.post('/api/rooms/:code/collect', async (req, res) => {
    const code = normalizeCode(req.params.code);
    const room = await store.getRoom(code);
    if (!room) throw new HttpError(404, 'Room not found.');
    await requirePlayer(req, room);
    const itemId = String(req.body?.itemId ?? '');
    if (!COLLECTIBLE_IDS.includes(itemId)) throw new HttpError(400, 'Unknown collectible.');

    let newlyEarned = false;
    const updated = await withLock(code, async () => {
      const fresh = await store.getRoom(code);
      if (!fresh) throw new HttpError(404, 'Room not found.');
      const player = await requirePlayer(req, fresh);
      const current = Array.isArray(player.collectibles) ? player.collectibles : [];
      if (!current.includes(itemId)) {
        newlyEarned = true;
        await store.updatePlayer(player.id, {
          collectibles: [...current, itemId].slice(0, COLLECTIBLE_IDS.length),
        });
      }
      return store.getRoom(code);
    });

    const viewer = await requirePlayer(req, updated);
    res.json({ ...(await buildState(updated, viewer)), collected: itemId, newlyEarned });
  });

  app.get('/api/rooms/:code/presence', async (req, res) => {
    const code = normalizeCode(req.params.code);
    const room = await store.getRoom(code);
    if (!room) throw new HttpError(404, 'Room not found.');
    await requirePlayer(req, room);
    const players = await store.listPlayers(code);
    res.json(await presencePayload(room, players));
  });

  app.post('/api/rooms/:code/presence', async (req, res) => {
    const code = normalizeCode(req.params.code);
    const room = await store.getRoom(code);
    if (!room) throw new HttpError(404, 'Room not found.');
    const player = await requirePlayer(req, room);
    const body = req.body || {};
    const x = clampNumber(body.x, -140, 140, 0);
    const y = clampNumber(body.y, -15, 90, 0);
    const z = clampNumber(body.z, -140, 140, 0);
    let heading = Number(body.heading);
    if (!Number.isFinite(heading)) heading = 0;
    heading = Math.atan2(Math.sin(heading), Math.cos(heading));
    const anim = PRESENCE_ANIMS.has(body.anim) ? body.anim : 'idle';
    presenceMap(code).set(player.id, {
      x: round3(x),
      y: round3(y),
      z: round3(z),
      heading: round3(heading),
      anim,
      at: Date.now(),
    });
    const players = await store.listPlayers(code);
    res.json(await presencePayload(room, players));
  });

  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  // ---- Static client ---------------------------------------------------

  const indexFile = path.join(DIST_DIR, 'index.html');
  if (fs.existsSync(indexFile)) {
    app.use(
      express.static(DIST_DIR, {
        index: false,
        maxAge: '1h',
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache');
        },
      }),
    );
  }

  app.use((req, res, next) => {
    if (req.method !== 'GET') return next();
    if (fs.existsSync(indexFile)) return res.sendFile(indexFile);
    return res
      .status(200)
      .type('text/plain')
      .send('TURMESTER API is running. Build the client with `npm run build` to serve the game UI.');
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const status = Number(error?.status) || 500;
    if (status >= 500) console.error('[turmester] request error:', error);
    res.status(status).json({
      error: status >= 500 ? 'Something went wrong on the server. Please try again.' : error.message,
    });
  });

  return app;
}
