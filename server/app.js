import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';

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

    for (const player of players) {
      const answerRow = answerByPlayer.get(player.id);
      if (!answerRow) continue;
      const evaluation = evaluationByPlayer.get(player.id) || {
        score: 0,
        feedback: 'No evaluation was returned for this answer.',
      };
      const score = clampScore(evaluation.score);
      const feedback =
        String(evaluation.feedback ?? '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 240) || 'Scored by the game master.';
      await store.updateAnswer(answerRow.id, { score, feedback });
      await store.updatePlayer(player.id, {
        score: (player.score || 0) + score,
        roundsPlayed: (player.roundsPlayed || 0) + 1,
      });
    }

    await store.updateRoom(room.code, {
      status: 'revealing',
      scoringSource,
      updatedAt: new Date().toISOString(),
    });
  }

  async function buildState(room, viewer) {
    const players = await store.listPlayers(room.code);
    const answers =
      room.roundNumber > 0 ? await store.listAnswers(room.code, room.roundNumber) : [];
    const answerByPlayer = new Map(answers.map((answer) => [answer.playerId, answer]));
    const revealing = room.status === 'revealing';

    const publicPlayers = players.map((player) => ({
      id: player.id,
      name: player.name,
      score: player.score,
      roundsPlayed: player.roundsPlayed,
      isHost: player.id === room.hostPlayerId,
      answered: answerByPlayer.has(player.id),
    }));

    const leaderboard = [...publicPlayers].sort(
      (a, b) =>
        b.score - a.score || b.roundsPlayed - a.roundsPlayed || a.name.localeCompare(b.name),
    );

    const me = viewer ? players.find((player) => player.id === viewer.id) : null;
    const myRow = viewer ? answerByPlayer.get(viewer.id) : null;

    return {
      room: roomView(room),
      you: me
        ? {
            id: me.id,
            name: me.name,
            isHost: me.id === room.hostPlayerId,
            score: me.score,
            roundsPlayed: me.roundsPlayed,
            answered: Boolean(myRow),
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
    const room = await store.getRoom(code);
    if (!room) throw new HttpError(404, 'Room not found.');
    const host = await requireHost(req, room);

    const updated = await withLock(code, async () => {
      const fresh = await store.getRoom(code);
      if (!fresh) throw new HttpError(404, 'Room not found.');
      if (fresh.status === 'question') throw new HttpError(409, 'A round is already in progress.');
      const roundNumber = fresh.roundNumber + 1;
      const challenge = await ai.generateChallenge({
        roundNumber,
        previousTitle: fresh.question?.title || null,
      });
      await store.updateRoom(code, {
        status: 'question',
        roundNumber,
        category: challenge.category,
        question: challenge,
        questionStartedAt: new Date().toISOString(),
        scoringSource: null,
        updatedAt: new Date().toISOString(),
      });
      return store.getRoom(code);
    });

    res.json(await buildState(updated, host));
  });

  app.post('/api/rooms/:code/answer', async (req, res) => {
    const code = normalizeCode(req.params.code);
    const room = await store.getRoom(code);
    if (!room) throw new HttpError(404, 'Room not found.');
    await requirePlayer(req, room);
    const answer = String(req.body?.answer ?? '').trim().slice(0, MAX_ANSWER_LENGTH);
    if (!answer) throw new HttpError(400, 'Write an answer before submitting.');

    const updated = await withLock(code, async () => {
      const fresh = await store.getRoom(code);
      if (!fresh) throw new HttpError(404, 'Room not found.');
      if (fresh.status !== 'question') {
        throw new HttpError(409, 'This round is not accepting answers right now.');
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
