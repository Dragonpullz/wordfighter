import { pgTable, text, integer, timestamp, jsonb, boolean, uuid, varchar } from "drizzle-orm/pg-core";

/** Guest players (no accounts yet in DEV). */
export const players = pgTable("players", {
  id: uuid("id").defaultRandom().primaryKey(),
  displayName: text("display_name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Offline-generated, deterministic puzzles. */
export const puzzles = pgTable("puzzles", {
  id: text("id").primaryKey(),
  payload: jsonb("payload").notNull(),
  checksum: text("checksum").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Two-player lobby with a shareable join code. */
export const lobbies = pgTable("lobbies", {
  id: uuid("id").defaultRandom().primaryKey(),
  code: varchar("code", { length: 6 }).unique().notNull(),
  hostPlayerId: uuid("host_player_id").references(() => players.id).notNull(),
  guestPlayerId: uuid("guest_player_id").references(() => players.id),
  hostReady: boolean("host_ready").default(false).notNull(),
  guestReady: boolean("guest_ready").default(false).notNull(),
  state: varchar("state", { length: 20 }).default("OPEN").notNull(),
  matchId: uuid("match_id"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** A single room/round of play. */
export const matches = pgTable("matches", {
  id: uuid("id").defaultRandom().primaryKey(),
  lobbyId: uuid("lobby_id").references(() => lobbies.id),
  puzzleId: text("puzzle_id").references(() => puzzles.id),
  roundNumber: integer("round_number").default(1).notNull(),
  winnerId: uuid("winner_id"),
  abandoned: boolean("abandoned").default(false).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Per-player word submissions, retained for history. */
export const submissions = pgTable("submissions", {
  id: uuid("id").defaultRandom().primaryKey(),
  matchId: uuid("match_id").references(() => matches.id),
  playerId: uuid("player_id").references(() => players.id),
  word: text("word").notNull(),
  valid: boolean("valid").notNull(),
  score: integer("score").default(0).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});
