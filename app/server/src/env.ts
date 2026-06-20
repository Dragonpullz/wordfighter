/** Centralized, validated environment configuration. */
function int(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function str(name: string, fallback: string): string {
  const raw = process.env[name];
  return raw === undefined || raw === "" ? fallback : raw;
}

export const env = {
  nodeEnv: str("NODE_ENV", "development"),
  serverPort: int("SERVER_PORT", 8000),
  databaseUrl: str("DATABASE_URL", "postgres://wordfighter:wordfighter@localhost:5432/wordfighter"),
  redisUrl: str("REDIS_URL", "redis://localhost:6379"),
  jwtSecret: str("JWT_SECRET", "local-word-fighter-secret-change-me"),
  accessTokenHours: int("ACCESS_TOKEN_HOURS", 12),
  wsTicketSeconds: int("WS_TICKET_SECONDS", 60),
  tickRateHz: int("TICK_RATE_HZ", 20),
  snapshotRateHz: int("SNAPSHOT_RATE_HZ", 10),
  roundSeconds: int("ROUND_SECONDS", 60),
  countdownSeconds: int("COUNTDOWN_SECONDS", 3),
} as const;
