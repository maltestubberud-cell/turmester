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
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  return { server, base, store, ai };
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
  const data = text ? JSON.parse(text) : {};
  return { status: response.status, data };
}

test('two players can create, join, play rounds and see a live leaderboard', async (t) => {
  const { server, base } = await startTestApp();
  t.after(() => server.close());

  const health = await api(base, '/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.store, 'memory');
  assert.equal(health.data.ai, false);
  assert.ok(health.data.warnings.length > 0, 'offline mode must be reported honestly');

  const created = await api(base, '/api/rooms', { method: 'POST', body: { name: 'Alex' } });
  assert.equal(created.status, 201);
  assert.match(created.data.code, /^[A-Z0-9]{5}$/);
  const hostCreds = { playerId: created.data.playerId, token: created.data.token };
  const code = created.data.code;
  assert.equal(created.data.state.room.status, 'lobby');
  assert.equal(created.data.state.you.isHost, true);

  const joined = await api(base, `/api/rooms/${code}/join`, {
    method: 'POST',
    body: { name: 'Sam' },
  });
  assert.equal(joined.status, 201);
  const guestCreds = { playerId: joined.data.playerId, token: joined.data.token };

  const duplicate = await api(base, `/api/rooms/${code}/join`, {
    method: 'POST',
    body: { name: 'sam' },
  });
  assert.equal(duplicate.status, 409);

  const missingRoom = await api(base, '/api/rooms/ZZZZZ/join', {
    method: 'POST',
    body: { name: 'Nope' },
  });
  assert.equal(missingRoom.status, 404);

  const stateBefore = await api(base, `/api/rooms/${code}/state`, { creds: hostCreds });
  assert.equal(stateBefore.data.players.length, 2);

  // Guests cannot start rounds; hosts can.
  const guestStart = await api(base, `/api/rooms/${code}/rounds/next`, {
    method: 'POST',
    creds: guestCreds,
  });
  assert.equal(guestStart.status, 403);

  const round1 = await api(base, `/api/rooms/${code}/rounds/next`, {
    method: 'POST',
    creds: hostCreds,
  });
  assert.equal(round1.status, 200);
  assert.equal(round1.data.room.status, 'question');
  assert.equal(round1.data.room.roundNumber, 1);
  assert.ok(round1.data.room.question.prompt.length > 10, 'question prompt should exist');
  assert.ok(round1.data.room.question.timeLimitSec >= 45);

  // Players may not read the room without valid credentials.
  const noCreds = await api(base, `/api/rooms/${code}/state`);
  assert.equal(noCreds.status, 401);

  // Host answers; the round waits for the guest.
  const hostAnswer = await api(base, `/api/rooms/${code}/answer`, {
    method: 'POST',
    body: { answer: 'I would stop, think and shelter, then signal with three whistle blasts.' },
    creds: hostCreds,
  });
  assert.equal(hostAnswer.status, 200);
  assert.equal(hostAnswer.data.room.status, 'question');
  assert.equal(hostAnswer.data.you.answered, true);
  // Other players' answers must not leak while the round is open.
  assert.equal(hostAnswer.data.reveal, null);
  assert.equal(hostAnswer.data.myAnswer.score, null);

  const emptyAnswer = await api(base, `/api/rooms/${code}/answer`, {
    method: 'POST',
    body: { answer: '   ' },
    creds: guestCreds,
  });
  assert.equal(emptyAnswer.status, 400);

  const guestAnswer = await api(base, `/api/rooms/${code}/answer`, {
    method: 'POST',
    body: {
      answer:
        'Move out of the wind, remove wet clothes, add dry layers and a sleeping bag, give a warm sweet drink and rewarm slowly.',
    },
    creds: guestCreds,
  });
  assert.equal(guestAnswer.status, 200);
  // Last answer auto-reveals and scores everyone 0-100.
  assert.equal(guestAnswer.data.room.status, 'revealing');
  assert.equal(guestAnswer.data.reveal.answers.length, 2);
  for (const entry of guestAnswer.data.reveal.answers) {
    assert.ok(entry.score >= 0 && entry.score <= 100, `score ${entry.score} in 0-100`);
    assert.ok(entry.feedback.length > 5, 'feedback should be present');
  }
  assert.ok(guestAnswer.data.myAnswer.score >= 0);
  assert.equal(guestAnswer.data.reveal.scoringSource, 'fallback');

  const leaderboard = guestAnswer.data.leaderboard;
  assert.equal(leaderboard.length, 2);
  assert.ok(leaderboard[0].score >= leaderboard[1].score, 'leaderboard sorted by score');
  const totalScore = leaderboard.reduce((sum, player) => sum + player.score, 0);
  assert.ok(totalScore > 0, 'scores are saved to players');

  // Answers are locked once the round is revealing.
  const lateAnswer = await api(base, `/api/rooms/${code}/answer`, {
    method: 'POST',
    body: { answer: 'too late' },
    creds: guestCreds,
  });
  assert.equal(lateAnswer.status, 409);

  // Host starts unlimited follow-up rounds; the challenge changes and progress accumulates.
  const round2 = await api(base, `/api/rooms/${code}/rounds/next`, {
    method: 'POST',
    creds: hostCreds,
  });
  assert.equal(round2.status, 200);
  assert.equal(round2.data.room.roundNumber, 2);
  assert.notEqual(round2.data.room.question.prompt, round1.data.room.question.prompt);
  assert.equal(round2.data.players.find((p) => p.id === hostCreds.playerId).score, leaderboard.find((p) => p.id === hostCreds.playerId).score);
  assert.equal(round2.data.myAnswer, null);

  // Host can reveal early without waiting for everyone.
  const revealed = await api(base, `/api/rooms/${code}/reveal`, {
    method: 'POST',
    creds: hostCreds,
  });
  assert.equal(revealed.status, 200);
  assert.equal(revealed.data.room.status, 'revealing');

  const round3 = await api(base, `/api/rooms/${code}/rounds/next`, {
    method: 'POST',
    creds: hostCreds,
  });
  assert.equal(round3.status, 200);
  assert.equal(round3.data.room.roundNumber, 3, 'players can keep starting new rounds forever');

  // Starting a round while one is already open is rejected.
  const doubleStart = await api(base, `/api/rooms/${code}/rounds/next`, {
    method: 'POST',
    creds: hostCreds,
  });
  assert.equal(doubleStart.status, 409);
});

test('rooms accept concurrent joins and keep player identities scoped to their room', async (t) => {
  const { server, base } = await startTestApp();
  t.after(() => server.close());

  const first = await api(base, '/api/rooms', { method: 'POST', body: { name: 'Host One' } });
  const second = await api(base, '/api/rooms', { method: 'POST', body: { name: 'Host Two' } });
  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  assert.notEqual(first.data.code, second.data.code);

  // A player token from room A must not work against room B.
  const crossRoom = await api(base, `/api/rooms/${second.data.code}/state`, {
    creds: { playerId: first.data.playerId, token: first.data.token },
  });
  assert.equal(crossRoom.status, 403);

  const joins = await Promise.all(
    ['Mia', 'Leo', 'Ada', 'Kai'].map((name) =>
      api(base, `/api/rooms/${first.data.code}/join`, { method: 'POST', body: { name } }),
    ),
  );
  for (const result of joins) assert.equal(result.status, 201);

  const state = await api(base, `/api/rooms/${first.data.code}/state`, {
    creds: { playerId: first.data.playerId, token: first.data.token },
  });
  assert.equal(state.data.players.length, 5);
});
