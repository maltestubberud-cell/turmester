import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';

import { createApp } from '../server/app.js';
import { createAI } from '../server/ai.js';
import { createStore } from '../server/store.js';

async function startTestApp() {
  const { store, warnings } = await createStore({});
  const ai = createAI({});
  const app = createApp({ store, ai, storeWarnings: warnings });
  const server = app.listen(0, '0.0.0.0');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;

  async function call(path, { method = 'GET', body, creds } = {}) {
    const headers = { 'content-type': 'application/json' };
    if (creds) {
      headers['x-player-id'] = creds.playerId;
      headers['x-player-token'] = creds.token;
    }
    const res = await fetch(`${base}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = await res.json().catch(() => null);
    return { status: res.status, json };
  }

  return { call, close: () => new Promise((resolve) => server.close(resolve)) };
}

test('v2 game master: adaptive difficulty, fair scoring with feedback, rounds won, final winner', async () => {
  const { call, close } = await startTestApp();
  try {
    const created = await call('/api/rooms', {
      method: 'POST',
      body: { name: 'Alice', difficultyMode: 'adaptive' },
    });
    assert.equal(created.status, 201);
    const code = created.json.code;
    const host = { playerId: created.json.playerId, token: created.json.token };
    assert.equal(created.json.state.room.difficultyMode, 'adaptive');
    assert.deepEqual(created.json.state.you.character, { outfit: 'ranger', accessory: 'hat' });
    assert.equal(created.json.state.you.roundsWon, 0);

    const joined = await call(`/api/rooms/${code}/join`, { method: 'POST', body: { name: 'Bob' } });
    assert.equal(joined.status, 201);
    const bob = { playerId: joined.json.playerId, token: joined.json.token };

    // Round 1: adaptive starts at medium, category rotates from the catalogue.
    const r1 = await call(`/api/rooms/${code}/rounds/next`, { method: 'POST', creds: host });
    assert.equal(r1.status, 200);
    assert.equal(r1.json.room.roundNumber, 1);
    assert.equal(r1.json.room.question.difficulty, 'medium');
    assert.ok(r1.json.room.question.category);
    assert.equal(r1.json.room.status, 'question');

    const answerA = 'Nature trail answer with observation, detail and careful reasoning about wildlife and weather.';
    const answerB = 'short';

    const a = await call(`/api/rooms/${code}/answer`, { method: 'POST', creds: host, body: { answer: answerA } });
    assert.equal(a.status, 200);
    // Answers stay hidden until everyone has submitted.
    assert.equal(a.json.room.status, 'question');
    assert.equal(a.json.reveal, null);
    const bobView = await call(`/api/rooms/${code}/state`, { creds: bob });
    assert.equal(bobView.json.reveal, null);
    assert.ok(!JSON.stringify(bobView.json).includes(answerA), 'other answers must stay hidden');

    const b = await call(`/api/rooms/${code}/answer`, { method: 'POST', creds: bob, body: { answer: answerB } });
    assert.equal(b.status, 200);
    // Everyone answered -> room auto-reveals with per-player scores + explanations.
    assert.equal(b.json.room.status, 'revealing');
    const reveal = b.json.reveal;
    assert.ok(reveal);
    assert.equal(reveal.answers.length, 2);
    for (const entry of reveal.answers) {
      assert.ok(Number.isInteger(entry.score) && entry.score >= 0 && entry.score <= 100);
      assert.ok(typeof entry.feedback === 'string' && entry.feedback.length > 5);
    }
    assert.ok(['easy', 'medium', 'hard'].includes(reveal.nextDifficulty));
    assert.ok(Array.isArray(reveal.winners));

    const hostBoard = await call(`/api/rooms/${code}/state`, { creds: host });
    const board = hostBoard.json.leaderboard;
    assert.equal(board.length, 2);
    assert.equal(board[0].rank, 1);
    assert.equal(board.reduce((sum, p) => sum + p.roundsPlayed, 0), 2);
    assert.equal(board.reduce((sum, p) => sum + p.roundsWon, 0), reveal.winners.length);
    const totalScore = board.reduce((sum, p) => sum + p.score, 0);
    const sumRevealed = reveal.answers.reduce((sum, e) => sum + e.score, 0);
    assert.equal(totalScore, sumRevealed);

    // End game: only the host can end it; the final winner is saved for everyone.
    const forbidden = await call(`/api/rooms/${code}/end`, { method: 'POST', creds: bob });
    assert.equal(forbidden.status, 403);
    const ended = await call(`/api/rooms/${code}/end`, { method: 'POST', creds: host });
    assert.equal(ended.status, 200);
    assert.equal(ended.json.room.ended, true);
    assert.equal(ended.json.room.finalWinner.name, board[0].name);
    assert.equal(ended.json.room.finalWinner.score, board[0].score);

    const afterEnd = await call(`/api/rooms/${code}/rounds/next`, { method: 'POST', creds: host });
    assert.equal(afterEnd.status, 409);
  } finally {
    await close();
  }
});

test('v2 fixed difficulty, character lock rules, collectibles and presence', async () => {
  const { call, close } = await startTestApp();
  try {
    const created = await call('/api/rooms', {
      method: 'POST',
      body: { name: 'Host', difficultyMode: 'hard' },
    });
    const code = created.json.code;
    const host = { playerId: created.json.playerId, token: created.json.token };

    const round = await call(`/api/rooms/${code}/rounds/next`, { method: 'POST', creds: host });
    assert.equal(round.json.room.question.difficulty, 'hard');

    // Locked outfits/accessories are rejected; unlocked ones are saved.
    const locked = await call(`/api/rooms/${code}/character`, {
      method: 'POST',
      creds: host,
      body: { outfit: 'summit', accessory: 'crown' },
    });
    assert.equal(locked.status, 403);
    const ok = await call(`/api/rooms/${code}/character`, {
      method: 'POST',
      creds: host,
      body: { outfit: 'lake', accessory: 'pack' },
    });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.json.you.character, { outfit: 'lake', accessory: 'pack' });
    assert.ok(ok.json.you.unlocked.outfits.includes('lake'));

    // Collectibles: validated, idempotent, stored on the player.
    const bad = await call(`/api/rooms/${code}/collect`, { method: 'POST', creds: host, body: { itemId: 'zz' } });
    assert.equal(bad.status, 400);
    const first = await call(`/api/rooms/${code}/collect`, { method: 'POST', creds: host, body: { itemId: 'c1' } });
    assert.equal(first.status, 200);
    assert.equal(first.json.newlyEarned, true);
    assert.deepEqual(first.json.you.collectibles, ['c1']);
    const again = await call(`/api/rooms/${code}/collect`, { method: 'POST', creds: host, body: { itemId: 'c1' } });
    assert.equal(again.json.newlyEarned, false);
    assert.deepEqual(again.json.you.collectibles, ['c1']);

    // Presence: position/heading/anim are clamped, stored and readable by the room.
    const sent = await call(`/api/rooms/${code}/presence`, {
      method: 'POST',
      creds: host,
      body: { x: 12.3456, y: 1.5, z: -8.2, heading: 9.5, anim: 'run' },
    });
    assert.equal(sent.status, 200);
    const self = sent.json.players.find((p) => p.id === host.playerId);
    assert.equal(self.presence.online, true);
    assert.ok(Math.abs(self.presence.heading) <= Math.PI + 0.001);
    assert.equal(self.presence.anim, 'run');

    const read = await call(`/api/rooms/${code}/presence`, { creds: host });
    assert.equal(read.status, 200);
    assert.equal(read.json.room.roundNumber, 1);
    assert.equal(read.json.players.find((p) => p.id === host.playerId).presence.x, 12.346);
  } finally {
    await close();
  }
});
