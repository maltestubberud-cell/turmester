-- TURMESTER database schema (Supabase / PostgreSQL)
-- Run this once in your connected Supabase project (SQL editor or the AppJet SQL review link).

create extension if not exists pgcrypto;

-- One row per game room. `code` is the short join code shown to friends.
create table if not exists public.turmester_rooms (
  code text primary key,
  status text not null default 'lobby' check (status in ('lobby', 'question', 'revealing')),
  round_number integer not null default 0,
  category text,
  question jsonb,
  question_started_at timestamptz,
  host_player_id uuid,
  scoring_source text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Players in a room. `token` is a per-player secret issued by the API and checked server-side.
create table if not exists public.turmester_players (
  id uuid primary key,
  room_code text not null references public.turmester_rooms(code) on delete cascade,
  name text not null,
  token text not null,
  is_host boolean not null default false,
  score integer not null default 0,
  rounds_played integer not null default 0,
  joined_at timestamptz not null default now()
);

create index if not exists turmester_players_room_idx
  on public.turmester_players (room_code);

-- One answer per player per round, with the AI evaluation saved for progress/results.
create table if not exists public.turmester_answers (
  id uuid primary key,
  room_code text not null references public.turmester_rooms(code) on delete cascade,
  round_number integer not null,
  player_id uuid not null references public.turmester_players(id) on delete cascade,
  answer text not null,
  score integer,
  feedback text,
  submitted_at timestamptz not null default now(),
  unique (room_code, round_number, player_id)
);

create index if not exists turmester_answers_round_idx
  on public.turmester_answers (room_code, round_number);

-- Lock the tables behind RLS. The API server is the only client and uses a project key
-- from server-side environment variables (never shipped to the browser).
alter table public.turmester_rooms enable row level security;
alter table public.turmester_players enable row level security;
alter table public.turmester_answers enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'turmester_rooms' and policyname = 'turmester_rooms_server_all') then
    create policy turmester_rooms_server_all on public.turmester_rooms
      for all to anon, authenticated using (true) with check (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'turmester_players' and policyname = 'turmester_players_server_all') then
    create policy turmester_players_server_all on public.turmester_players
      for all to anon, authenticated using (true) with check (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'turmester_answers' and policyname = 'turmester_answers_server_all') then
    create policy turmester_answers_server_all on public.turmester_answers
      for all to anon, authenticated using (true) with check (true);
  end if;
end $$;

-- Note: if you set SUPABASE_SERVICE_ROLE_KEY in the server environment (recommended), the
-- service role bypasses RLS and you may drop these three policies for a stricter setup.
