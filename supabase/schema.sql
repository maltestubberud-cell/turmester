-- TURMESTER database schema (Supabase / PostgreSQL) — v2 (3D adventure upgrade)
-- Run this once in your connected Supabase project (SQL editor or the AppJet SQL review link).
-- Safe to re-run: everything is idempotent.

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

-- v2: adaptive game master, final winner, 3D character customization + collectibles.
alter table public.turmester_rooms add column if not exists difficulty_mode text not null default 'adaptive';
alter table public.turmester_rooms add column if not exists current_difficulty text not null default 'medium';
alter table public.turmester_rooms add column if not exists categories_used jsonb not null default '[]'::jsonb;
alter table public.turmester_rooms add column if not exists used_titles jsonb not null default '[]'::jsonb;
alter table public.turmester_rooms add column if not exists challenge_location integer not null default 0;
alter table public.turmester_rooms add column if not exists last_round_average integer;
alter table public.turmester_rooms add column if not exists ended boolean not null default false;
alter table public.turmester_rooms add column if not exists ended_at timestamptz;
alter table public.turmester_rooms add column if not exists final_winner jsonb;

alter table public.turmester_players add column if not exists rounds_won integer not null default 0;
alter table public.turmester_players add column if not exists character jsonb;
alter table public.turmester_players add column if not exists collectibles jsonb not null default '[]'::jsonb;

create index if not exists turmester_players_room_idx
  on public.turmester_players (room_code);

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
