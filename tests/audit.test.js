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
  return { server, base, store };
}

async function api(base, path, { method = 'GET', body, creds } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (creds) {
    headers['x-player-id'] = creds.playerId;
    headers['x-player-token'] = creds.token;
  }
  const response = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : {} };
}

async function twoPlayers(base) {
  const created = await api(base, '/api/rooms', { method: 'POST', body: { name: 'Ava' } });
  assert.equal(created.status, 201);
  const code = created.data.code;
  const host = { playerId: created.data.playerId, token: created.data.token };
  const joined = await api(base, `/api/rooms/${code}/join`, { method: 'POST', body: { name: 'Bo' } });
  assert.equal(joined.status, 201);
  const guest = { playerId: joined.data.playerId, token: joined.data.token };
  return { code, host, guest };
}

test('timer expiry auto-reveals the round and rejects a late answer', async (t) => {
  const { server, base, store } = await startTestApp();
  t.after(() => server.close());

  const { code, host, guest } = await twoPlayers(base);

  const round = await api(base, `/api/rooms/${code}/rounds/next`, { method: 'POST', creds: host });
  assert.equal(round.status, 200);
  assert.equal(round.data.room.status, 'question');

  // Fast-forward the clock: pretend the question was issued an hour ago.
  await store.updateRoom(code, { questionStartedAt: new Date(Date.now() - 3600_000).toISOString() });

  const late = await api(base, `/api/rooms/${code}/answer`, {
    method: 'POST',
    creds: guest,
    body: { answer: 'An answer that arrives far too late' },
  });
  assert.equal(late.status, 409, 'late answers must be rejected');
  assert.match(String(late.data.error), /not accepting|time/i);

  const after = await api(base, `/api/rooms/${code}/state`, { creds: guest });
  assert.equal(after.status, 200);
  assert.equal(after.data.room.status, 'revealing', 'expired round reveals automatically');
  assert.ok(after.data.reveal, 'expired round is scored');
  assert.equal(after.data.reveal.answers.length, 2, 'every player is scored, even unanswered ones');
  for (const entry of after.data.reveal.answers) {
    assert.ok(entry.score >= 0 && entry.score <= 100, `late score ${entry.score} within 0-100`);
  }
  for (const player of after.data.players) {
    assert.ok(player.score >= 0 && player.score <= 100, 'player totals stay within a round score');
  }

  // The host can immediately move on to the next round.
  const next = await api(base, `/api/rooms/${code}/rounds/next`, { method: 'POST', creds: host });
  assert.equal(next.status, 200);
  assert.equal(next.data.room.status, 'question');
  assert.equal(next.data.room.roundNumber, 2);
});

test('finished rooms stop accepting answers and next rounds', async (t) => {
  const { server, base } = await startTestApp();
  t.after(() => server.close());

  const { code, host } = await twoPlayers(base);
  assert.equal((await api(base, `/api/rooms/${code}/rounds/next`, { method: 'POST', creds: host })).status, 200);
  const ended = await api(base, `/api/rooms/${code}/end`, { method: 'POST', creds: host });
  assert.equal(ended.status, 200);

  const answer = await api(base, `/api/rooms/${code}/answer`, {
    method: 'POST',
    creds: host,
    body: { answer: 'Still here' },
  });
  assert.equal(answer.status, 409, 'answered after end game must be refused');
  const next = await api(base, `/api/rooms/${code}/rounds/next`, { method: 'POST', creds: host });
  assert.equal(next.status, 409, 'no new rounds after the game ended');
});

test('unlimited rounds: 10 consecutive rounds stay unique, scored, fair and accumulated', async (t) => {
  const { server, base } = await startTestApp();
  t.after(() => server.close());

  const { code, host, guest } = await twoPlayers(base);
  const seen = new Set();

  for (let r = 1; r <= 10; r++) {
    const start = await api(base, `/api/rooms/${code}/rounds/next`, { method: 'POST', creds: host });
    assert.equal(start.status, 200, `round ${r} starts`);
    assert.equal(start.data.room.roundNumber, r);
    assert.equal(start.data.room.status, 'question');
    const q = start.data.room.question;
    assert.ok(q.prompt.length > 10, 'question prompt present');
    assert.ok(['easy', 'medium', 'hard'].includes(q.difficulty), 'difficulty is valid');
    const key = q.prompt;
    assert.ok(!seen.has(key), `round ${r} repeats an earlier question`);
    seen.add(key);
    assert.equal(start.data.reveal, null, 'a new round never leaks the previous reveal');

    const a = await api(base, `/api/rooms/${code}/answer`, {
      method: 'POST',
      creds: host,
      body: { answer: 'Follow the marked trail, check the weather, carry water, read the map and keep a steady pace while watching wildlife and the terrain around every bend.' },
    });
    assert.equal(a.status, 200);
    assert.equal(a.data.reveal, null, 'answers stay hidden until everyone submits');
    assert.equal(a.data.myAnswer.score, null, 'no score before the reveal');

    const b = await api(base, `/api/rooms/${code}/answer`, {
      method: 'POST',
      creds: guest,
      body: { answer: 'Go' },
    });
    assert.equal(b.status, 200);
    assert.equal(b.data.room.status, 'revealing', 'last answer reveals the round');
    const reveal = b.data.reveal;
    assert.ok(reveal, 'reveal payload present');
    assert.equal(reveal.answers.length, 2, 'both players scored together');
    for (const entry of reveal.answers) {
      assert.ok(entry.score >= 0 && entry.score <= 100, `score ${entry.score} within 0-100`);
      assert.ok(typeof entry.feedback === 'string' && entry.feedback.length > 3, 'feedback explains the score');
    }
    assert.ok(reveal.nextDifficulty && typeof reveal.nextDifficulty === 'string');

    const board = b.data.leaderboard;
    assert.equal(board.length, 2);
    for (let i = 1; i < board.length; i++) {
      assert.ok(board[i - 1].score >= board[i].score, 'leaderboard sorted by total score');
    }
    const sum = board.reduce((acc, p) => acc + p.score, 0);
    assert.ok(sum > 0, 'scores accumulate on the leaderboard every round');
  }

  const state = await api(base, `/api/rooms/${code}/state`, { creds: host });
  assert.equal(state.data.room.roundNumber, 10);
  assert.equal(state.data.leaderboard.length, 2);
  assert.ok(
    state.data.leaderboard.reduce((sum, p) => sum + p.roundsWon, 0) >= 1,
    'round wins are tracked across rounds',
  );
});
