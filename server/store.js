import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const nowIso = () => new Date().toISOString();

function mapRoom(row) {
  if (!row) return null;
  return {
    code: row.code,
    status: row.status,
    roundNumber: row.round_number ?? 0,
    category: row.category ?? null,
    question: row.question ?? null,
    questionStartedAt: row.question_started_at ?? null,
    hostPlayerId: row.host_player_id ?? null,
    scoringSource: row.scoring_source ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function roomToRow(room) {
  return {
    code: room.code,
    status: room.status,
    round_number: room.roundNumber ?? 0,
    category: room.category ?? null,
    question: room.question ?? null,
    question_started_at: room.questionStartedAt ?? null,
    host_player_id: room.hostPlayerId ?? null,
    scoring_source: room.scoringSource ?? null,
    created_at: room.createdAt ?? nowIso(),
    updated_at: room.updatedAt ?? nowIso(),
  };
}

function mapPlayer(row) {
  if (!row) return null;
  return {
    id: row.id,
    roomCode: row.room_code,
    name: row.name,
    token: row.token,
    isHost: Boolean(row.is_host),
    score: row.score ?? 0,
    roundsPlayed: row.rounds_played ?? 0,
    joinedAt: row.joined_at,
  };
}

function playerToRow(player) {
  return {
    id: player.id,
    room_code: player.roomCode,
    name: player.name,
    token: player.token,
    is_host: Boolean(player.isHost),
    score: player.score ?? 0,
    rounds_played: player.roundsPlayed ?? 0,
    joined_at: player.joinedAt ?? nowIso(),
  };
}

function mapAnswer(row) {
  if (!row) return null;
  return {
    id: row.id,
    roomCode: row.room_code,
    roundNumber: row.round_number,
    playerId: row.player_id,
    answer: row.answer,
    score: row.score,
    feedback: row.feedback,
    submittedAt: row.submitted_at,
  };
}

/** In-memory store: used for local play and tests when Supabase is not configured. */
export function memoryStore() {
  const rooms = new Map();
  const players = new Map();
  const answers = new Map();
  const answerKey = (code, round, playerId) => `${code}|${round}|${playerId}`;
  const clone = (value) => (value == null ? value : structuredClone(value));

  return {
    kind: 'memory',
    async createRoom(room, hostPlayer) {
      rooms.set(room.code, clone(room));
      players.set(hostPlayer.id, clone(hostPlayer));
    },
    async getRoom(code) {
      return clone(rooms.get(code)) ?? null;
    },
    async updateRoom(code, patch) {
      const room = rooms.get(code);
      if (!room) return null;
      Object.assign(room, patch);
      return clone(room);
    },
    async listPlayers(code) {
      return [...players.values()]
        .filter((p) => p.roomCode === code)
        .sort((a, b) => String(a.joinedAt).localeCompare(String(b.joinedAt)))
        .map(clone);
    },
    async getPlayer(id) {
      return clone(players.get(id)) ?? null;
    },
    async addPlayer(player) {
      players.set(player.id, clone(player));
      return clone(player);
    },
    async updatePlayer(id, patch) {
      const player = players.get(id);
      if (!player) return null;
      Object.assign(player, patch);
      return clone(player);
    },
    async saveAnswer(roomCode, roundNumber, playerId, answer) {
      const key = answerKey(roomCode, roundNumber, playerId);
      const existing = answers.get(key);
      let row;
      if (existing) {
        existing.answer = answer;
        existing.score = null;
        existing.feedback = null;
        existing.submittedAt = nowIso();
        row = existing;
      } else {
        row = {
          id: crypto.randomUUID(),
          roomCode,
          roundNumber,
          playerId,
          answer,
          score: null,
          feedback: null,
          submittedAt: nowIso(),
        };
        answers.set(key, row);
      }
      return clone(row);
    },
    async listAnswers(roomCode, roundNumber) {
      return [...answers.values()]
        .filter((a) => a.roomCode === roomCode && a.roundNumber === roundNumber)
        .map(clone);
    },
    async updateAnswer(id, patch) {
      for (const answer of answers.values()) {
        if (answer.id === id) {
          Object.assign(answer, patch);
          return clone(answer);
        }
      }
      return null;
    },
  };
}

/** Supabase-backed store: rooms, players, answers and progress persist across restarts. */
export function supabaseStore(client) {
  const table = (name) => client.from(name);

  async function unwrap(result, label) {
    if (result.error) throw new Error(`${label}: ${result.error.message}`);
    return result.data;
  }

  return {
    kind: 'supabase',
    async createRoom(room, hostPlayer) {
      await unwrap(await table('turmester_rooms').insert(roomToRow(room)), 'Could not create room');
      const host = await table('turmester_players').insert(playerToRow(hostPlayer));
      if (host.error) {
        await table('turmester_rooms').delete().eq('code', room.code);
        throw new Error(`Could not add host player: ${host.error.message}`);
      }
    },
    async getRoom(code) {
      const data = await unwrap(
        await table('turmester_rooms').select('*').eq('code', code).maybeSingle(),
        'Room lookup failed',
      );
      return mapRoom(data);
    },
    async updateRoom(code, patch) {
      const row = { updated_at: patch.updatedAt ?? nowIso() };
      if (patch.status !== undefined) row.status = patch.status;
      if (patch.roundNumber !== undefined) row.round_number = patch.roundNumber;
      if (patch.category !== undefined) row.category = patch.category;
      if (patch.question !== undefined) row.question = patch.question;
      if (patch.questionStartedAt !== undefined) row.question_started_at = patch.questionStartedAt;
      if (patch.scoringSource !== undefined) row.scoring_source = patch.scoringSource;
      const data = await unwrap(
        await table('turmester_rooms').update(row).eq('code', code).select('*').maybeSingle(),
        'Room update failed',
      );
      return mapRoom(data);
    },
    async listPlayers(code) {
      const data = await unwrap(
        await table('turmester_players').select('*').eq('room_code', code).order('joined_at', { ascending: true }),
        'Player lookup failed',
      );
      return (data ?? []).map(mapPlayer);
    },
    async getPlayer(id) {
      const data = await unwrap(
        await table('turmester_players').select('*').eq('id', id).maybeSingle(),
        'Player lookup failed',
      );
      return mapPlayer(data);
    },
    async addPlayer(player) {
      await unwrap(await table('turmester_players').insert(playerToRow(player)), 'Could not join room');
      return player;
    },
    async updatePlayer(id, patch) {
      const row = {};
      if (patch.score !== undefined) row.score = patch.score;
      if (patch.roundsPlayed !== undefined) row.rounds_played = patch.roundsPlayed;
      if (patch.name !== undefined) row.name = patch.name;
      const data = await unwrap(
        await table('turmester_players').update(row).eq('id', id).select('*').maybeSingle(),
        'Player update failed',
      );
      return mapPlayer(data);
    },
    async saveAnswer(roomCode, roundNumber, playerId, answer) {
      const existing = await unwrap(
        await table('turmester_answers')
          .select('*')
          .match({ room_code: roomCode, round_number: roundNumber, player_id: playerId })
          .maybeSingle(),
        'Answer lookup failed',
      );
      if (existing) {
        const updated = await unwrap(
          await table('turmester_answers')
            .update({ answer, score: null, feedback: null, submitted_at: nowIso() })
            .eq('id', existing.id)
            .select('*')
            .maybeSingle(),
          'Answer update failed',
        );
        return mapAnswer(updated);
      }
      const inserted = await unwrap(
        await table('turmester_answers')
          .insert({
            id: crypto.randomUUID(),
            room_code: roomCode,
            round_number: roundNumber,
            player_id: playerId,
            answer,
            score: null,
            feedback: null,
            submitted_at: nowIso(),
          })
          .select('*')
          .maybeSingle(),
        'Answer save failed',
      );
      return mapAnswer(inserted);
    },
    async listAnswers(roomCode, roundNumber) {
      const data = await unwrap(
        await table('turmester_answers').select('*').match({ room_code: roomCode, round_number: roundNumber }),
        'Answers lookup failed',
      );
      return (data ?? []).map(mapAnswer);
    },
    async updateAnswer(id, patch) {
      const row = {};
      if (patch.score !== undefined) row.score = patch.score;
      if (patch.feedback !== undefined) row.feedback = patch.feedback;
      const data = await unwrap(
        await table('turmester_answers').update(row).eq('id', id).select('*').maybeSingle(),
        'Answer update failed',
      );
      return mapAnswer(data);
    },
  };
}

/**
 * Picks the Supabase store when a project URL and key are configured (and the schema is present),
 * otherwise falls back to the in-memory store and reports why.
 */
export async function createStore(env = process.env) {
  const warnings = [];
  const url = String(env.SUPABASE_URL || '').trim();
  const key = String(env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_ANON_KEY || '').trim();

  if (!url || !key) {
    warnings.push(
      'Supabase is not connected (SUPABASE_URL / SUPABASE_ANON_KEY missing). Rooms live in memory and reset when the server restarts.',
    );
    return { store: memoryStore(), warnings };
  }

  try {
    const client = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const probe = await client.from('turmester_rooms').select('code').limit(1);
    if (probe.error) {
      warnings.push(
        `Supabase is connected but the TURMESTER schema is not ready (${probe.error.message}). Run supabase/schema.sql, then redeploy. Rooms are kept in memory for now.`,
      );
      return { store: memoryStore(), warnings };
    }
    return { store: supabaseStore(client), warnings };
  } catch (error) {
    warnings.push(`Supabase connection failed (${error.message}). Rooms are kept in memory for now.`);
    return { store: memoryStore(), warnings };
  }
}
