# Word Fighter

Real-time multiplayer word-path arena. This is the production-track build; the
top-level `../poc/` folder is a throwaway gameplay reference only.

## Stack

| Layer | Choice |
| --- | --- |
| Client | Phaser 3 + Vite + TypeScript |
| Transport | Socket.io (authoritative server) |
| Server | Node + Express + Socket.io |
| Live state | One authoritative Node process per room |
| Matchmaking / fan-out | Redis + Redis Pub/Sub (Socket.io adapter) |
| Persistence | PostgreSQL via Drizzle |
| Edge | NGINX (reverse proxy + rate limiting, no TLS in DEV) |
| Orchestration | Docker Compose (with `compose watch` hot reload) |

Monorepo via npm workspaces: `shared/` (pure game rules + types) is consumed by
both `client/` and `server/`, so movement, scoring, and validation stay
identical on both sides.

## Run (DEV)

```bash
cd app
cp .env.example .env
docker compose up --build        # or: docker compose watch
```

Open <http://localhost:8080/>. Open a second browser/device on the same LAN to
see both avatars in the shared `dev-room`. Health check:

```bash
curl http://localhost:8080/api/v1/health
```

Movement: WASD or arrow keys (eight directions). The server is authoritative;
the client only renders snapshots.

## Local (no Docker)

```bash
cd app
npm install
# Requires local Postgres + Redis, then in separate shells:
npm run dev:server
npm run dev:client
```

## Layout

```
app/
  shared/   types + pure game rules (no I/O)
  server/   game server, Socket.io, Redis, Drizzle/Postgres
  client/   Phaser 3 client
  nginx/    edge reverse proxy + rate limiting
  infra/db/ Postgres schema bootstrap (init.sql)
```

## Status

DEV skeleton: end-to-end pipes (auth -> ws ticket -> Socket.io -> authoritative
20 Hz tick -> 10 Hz snapshot -> Phaser render, movement round-trip). Next:
port the deterministic puzzle/dictionary generator and full gameplay (paths,
scoring, items, tie-breakers) from the POC.
