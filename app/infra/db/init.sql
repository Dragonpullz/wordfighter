-- DEV schema bootstrap. Mirrors server/src/db/schema.ts. Applied automatically
-- by the Postgres image on first init. For real migrations, switch to
-- drizzle-kit (drizzle.config.ts is already in place).
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS players (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS puzzles (
  id TEXT PRIMARY KEY,
  payload JSONB NOT NULL,
  checksum TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS lobbies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(6) UNIQUE NOT NULL,
  host_player_id UUID NOT NULL REFERENCES players(id),
  guest_player_id UUID REFERENCES players(id),
  host_ready BOOLEAN NOT NULL DEFAULT false,
  guest_ready BOOLEAN NOT NULL DEFAULT false,
  state VARCHAR(20) NOT NULL DEFAULT 'OPEN',
  match_id UUID,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS matches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lobby_id UUID REFERENCES lobbies(id),
  puzzle_id TEXT REFERENCES puzzles(id),
  round_number INTEGER NOT NULL DEFAULT 1,
  winner_id UUID,
  abandoned BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id UUID REFERENCES matches(id),
  player_id UUID REFERENCES players(id),
  word TEXT NOT NULL,
  valid BOOLEAN NOT NULL,
  score INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
