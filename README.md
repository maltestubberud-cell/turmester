# TURMESTER

Multiplayer outdoor-adventure quiz race. Create a room, share a 5-letter code, and the AI game master
invents a fresh challenge every round and scores every answer from 0–100. Unlimited rounds, live
leaderboard, gold/silver/bronze podium, progress saved automatically.

## Stack

- **Server**: Node 22+ / Express 5 — serves the built React client and the JSON API on `0.0.0.0:$PORT`.
- **Client**: React 19 + Vite + TypeScript, mobile-first, dark green / light green / white.
- **AI**: OpenAI (server-side only) for generating challenges and scoring answers 0–100.
- **Database / multiplayer**: Supabase (`turmester_rooms`, `turmester_players`, `turmester_answers`).

Secrets never reach the browser: the client only talks to `/api/*`, and the server holds `OPENAI_API_KEY`
and the Supabase key.

## Modes

| Service     | Configured                         | Not configured                             |
| ----------- | ---------------------------------- | ------------------------------------------ |
| Game master | OpenAI generates + judges          | Practice engine (deterministic, labelled)  |
| Storage     | Supabase (shared across devices)   | In-memory (resets when the server restarts)|

The UI always shows which mode is active (`Live` pill vs. `Practice mode` notice).

## Environment variables (Settings → Environment variables)

| Name                    | Purpose                                                        |
| ----------------------- | -------------------------------------------------------------- |
| `OPENAI_API_KEY`        | Required for real AI question generation and 0–100 scoring     |
| `OPENAI_MODEL`          | Optional, defaults to `gpt-4o-mini`                            |
| `OPENAI_BASE_URL`       | Optional, defaults to `https://api.openai.com/v1`              |
| `SUPABASE_URL`          | Project URL (AppJet Settings → Supabase can set this)          |
| `SUPABASE_SERVICE_ROLE_KEY` | Preferred server key (falls back to `SUPABASE_ANON_KEY`)   |

## Supabase setup

1. Connect Supabase in **Settings → Supabase** (or add `SUPABASE_URL` + key).
2. Run [`supabase/schema.sql`](supabase/schema.sql) once — e.g. with the AppJet SQL review link, or paste it
   into the Supabase SQL editor. It creates the three `turmester_*` tables and a `turmester_leaderboard` view.
3. Restart/redeploy. The Home page pill switches to **Live**.

## API

All player-scoped calls authenticate with `x-player-id` and `x-player-token` headers.

| Method & path                        | Purpose                                  |
| ------------------------------------ | ---------------------------------------- |
| `GET /api/health`                    | Mode + config status (no secrets)        |
| `POST /api/rooms`                    | `{ name }` → create room, become host    |
| `POST /api/rooms/:code/join`         | `{ name }` → join with a code            |
| `GET /api/rooms/:code/state`         | Full room state (players, round, scores) |
| `POST /api/rooms/:code/rounds/next`  | Host: generate + publish the next round  |
| `POST /api/rooms/:code/answer`       | `{ answer }` → lock in an answer         |
| `POST /api/rooms/:code/reveal`       | Host: score + reveal immediately         |

When every player has answered (or the timer expires) the round reveals automatically.

## Scripts

```bash
npm install
npm run build   # typecheck + build client to dist/
npm start       # serve dist/ + API on PORT (default 3000)
npm test        # API workflow tests (node:test)
```
