import { randomBytes } from "node:crypto";
import { Router, type Request, type Response } from "express";
import { eq } from "drizzle-orm";
import { db, pingDatabase } from "./db/client.js";
import { players, lobbies, matches } from "./db/schema.js";
import { createAccessToken, verifyAccessToken, ticketStore, type TokenClaims } from "./auth.js";
import { env } from "./env.js";
import { puzzleForIndex } from "./game/puzzles.js";
import type { RoomManager } from "./game/manager.js";
import { normalizeDisplayName } from "./validation.js";

/** Safely extract a single string route param (Express types it as string | string[]). */
function param(req: Request, name: string): string {
  const v = req.params[name];
  return typeof v === "string" ? v : "";
}

/** Fighter name pool — POC-compatible random names. */
const FIGHTER_NAMES = [
  "WarBlade", "LexiKnight", "RiddleRage", "LogicLord", "VerseVanguard",
  "SolveStrike", "WordWarrior", "QuestCipher", "BattleLex", "LogicLancer",
  "MythSolver", "ZenithWords", "GritGrammar", "CipherChamp", "BladeScript",
  "TacticalTome", "VerseVictor", "SolveSlayer", "RuneRiddle", "WordWarden",
  "BattlePuzzle", "LexiCore", "IronSyntax", "QuestConquer", "SolveSage",
  "DraftDuelist", "WarCipher", "FluentFury", "PuzzlePilot", "LexiLance",
  "WordWraith", "LogicLegion", "CrestCipher", "SolveSentinel", "VerseViper",
  "BattleGloss", "MythMarker", "RiddleRonin", "WordWarlord", "LogicLink",
  "ZenithSolve", "BladeLex", "QuestQuill", "WarSyntax", "PuzzlePaladin",
  "CipherCrest", "SolveScout", "VerseValor", "WordWrecker", "LogicLegend",
];

function lobbyCode(): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  const limit = 256 - (256 % chars.length); // rejection threshold to avoid modulo bias
  const bytes = randomBytes(12); // extra bytes for rejection sampling headroom
  let code = "";
  for (let i = 0; i < bytes.length && code.length < 6; i++) {
    if (bytes[i]! < limit) code += chars[bytes[i]! % chars.length];
  }
  // Extremely unlikely fallback: if we rejected too many, just grab more bytes.
  while (code.length < 6) {
    const extra = randomBytes(1);
    if (extra[0]! < limit) code += chars[extra[0]! % chars.length];
  }
  return code;
}

function expiresAt(): Date { return new Date(Date.now() + 2 * 60 * 60 * 1000); }

/** Extract and verify bearer token, returning claims or null. */
function auth(req: Request): TokenClaims | null {
  const header = req.header("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  return verifyAccessToken(token);
}

interface LobbyPlayerResp { id: string; displayName: string; ready: boolean; isHost: boolean; }
interface LobbyResp { id: string; code: string; state: string; players: LobbyPlayerResp[]; matchId: string | null; expiresAt: string; }

async function serializeLobby(lobbyRow: typeof lobbies.$inferSelect): Promise<LobbyResp> {
  const result: LobbyPlayerResp[] = [];
  const host = await db.query.players.findFirst({ where: eq(players.id, lobbyRow.hostPlayerId) });
  if (host) result.push({ id: host.id, displayName: host.displayName, ready: lobbyRow.hostReady, isHost: true });
  if (lobbyRow.guestPlayerId) {
    const guest = await db.query.players.findFirst({ where: eq(players.id, lobbyRow.guestPlayerId) });
    if (guest) result.push({ id: guest.id, displayName: guest.displayName, ready: lobbyRow.guestReady, isHost: false });
  }
  return { id: lobbyRow.id, code: lobbyRow.code, state: lobbyRow.state, players: result, matchId: lobbyRow.matchId, expiresAt: lobbyRow.expiresAt.toISOString() };
}

export function createApi(rooms: RoomManager): Router {
  const api = Router();

  api.get("/health", async (_req: Request, res: Response) => {
    try { await pingDatabase(); res.json({ status: "ok" }); } catch { res.status(503).json({ status: "degraded" }); }
  });

  // ---- Auth -----------------------------------------------------------------

  api.post("/auth/guest", async (req: Request, res: Response) => {
    const displayName = normalizeDisplayName(req.body?.displayName, 20)
      ?? FIGHTER_NAMES[Math.floor(Math.random() * FIGHTER_NAMES.length)]
      ?? "Fighter";
    const [player] = await db.insert(players).values({ displayName }).returning();
    if (!player) { res.status(500).json({ detail: "could not create player" }); return; }
    res.json({ accessToken: createAccessToken(player.id, player.displayName), player: { id: player.id, displayName: player.displayName } });
  });

  api.post("/auth/ws-ticket", (req: Request, res: Response) => {
    const claims = auth(req);
    if (!claims) { res.status(401).json({ detail: "invalid or missing token" }); return; }
    res.json({ ticket: ticketStore.issue(claims.sub, claims.name), expiresIn: env.wsTicketSeconds });
  });

  // ---- Lobbies --------------------------------------------------------------

  api.post("/lobbies", async (req: Request, res: Response) => {
    const claims = auth(req);
    if (!claims) { res.status(401).json({ detail: "unauthorized" }); return; }
    const code = lobbyCode();
    const [lobby] = await db.insert(lobbies).values({
      code, hostPlayerId: claims.sub, expiresAt: expiresAt(),
    }).returning();
    if (!lobby) { res.status(500).json({ detail: "could not create lobby" }); return; }
    res.json(await serializeLobby(lobby));
  });

  api.post("/lobbies/solo", async (req: Request, res: Response) => {
    const claims = auth(req);
    if (!claims) { res.status(401).json({ detail: "unauthorized" }); return; }
    const code = lobbyCode();
    const puzzle = puzzleForIndex(rooms.roomCount);
    const [lobby] = await db.insert(lobbies).values({
      code, hostPlayerId: claims.sub, hostReady: true, state: "STARTED", expiresAt: expiresAt(),
    }).returning();
    if (!lobby) { res.status(500).json({ detail: "could not create lobby" }); return; }
    const [match] = await db.insert(matches).values({ lobbyId: lobby.id, puzzleId: puzzle.id }).returning();
    if (!match) { res.status(500).json({ detail: "could not create match" }); return; }
    await db.update(lobbies).set({ matchId: match.id }).where(eq(lobbies.id, lobby.id));
    lobby.matchId = match.id;
    const room = rooms.createRoom(match.id, puzzle);
    room.ensurePlayer(claims.sub, claims.name);
    res.json(await serializeLobby(lobby));
  });

  api.post("/lobbies/:code/join", async (req: Request, res: Response) => {
    const claims = auth(req);
    if (!claims) { res.status(401).json({ detail: "unauthorized" }); return; }
    const code = param(req, "code").toUpperCase();
    const lobby = await db.query.lobbies.findFirst({ where: eq(lobbies.code, code) });
    if (!lobby || lobby.expiresAt <= new Date()) { res.status(404).json({ detail: "Lobby not found or expired" }); return; }
    if (claims.sub === lobby.hostPlayerId || claims.sub === lobby.guestPlayerId) {
      res.json(await serializeLobby(lobby));
      return;
    }
    if (lobby.matchId && !rooms.get(lobby.matchId)) {
      await db.update(lobbies).set({ matchId: null, state: "OPEN", hostReady: false, guestReady: false }).where(eq(lobbies.id, lobby.id));
      lobby.matchId = null; lobby.state = "OPEN"; lobby.hostReady = false; lobby.guestReady = false;
    }
    if (lobby.matchId || (lobby.state !== "OPEN" && lobby.state !== "READY")) {
      res.status(409).json({ detail: "Match is already in progress" }); return;
    }
    if (lobby.guestPlayerId) { res.status(409).json({ detail: "Lobby already has two players" }); return; }
    await db.update(lobbies).set({ guestPlayerId: claims.sub, hostReady: false, guestReady: false, state: "OPEN" }).where(eq(lobbies.id, lobby.id));
    lobby.guestPlayerId = claims.sub; lobby.hostReady = false; lobby.guestReady = false; lobby.state = "OPEN";
    res.json(await serializeLobby(lobby));
  });

  api.get("/lobbies/:id", async (req: Request, res: Response) => {
    const claims = auth(req);
    if (!claims) { res.status(401).json({ detail: "unauthorized" }); return; }
    const lobbyId = param(req, "id");
    const lobby = await db.query.lobbies.findFirst({ where: eq(lobbies.id, lobbyId) });
    if (!lobby) { res.status(404).json({ detail: "Lobby not found" }); return; }
    if (claims.sub !== lobby.hostPlayerId && claims.sub !== lobby.guestPlayerId) {
      res.status(403).json({ detail: "You are not in this lobby" }); return;
    }
    res.json(await serializeLobby(lobby));
  });

  api.post("/lobbies/:id/leave", async (req: Request, res: Response) => {
    const claims = auth(req);
    if (!claims) { res.status(401).json({ detail: "unauthorized" }); return; }
    const lobbyId = param(req, "id");
    const lobby = await db.query.lobbies.findFirst({ where: eq(lobbies.id, lobbyId) });
    if (!lobby) { res.status(404).json({ detail: "Lobby not found" }); return; }
    if (claims.sub !== lobby.hostPlayerId && claims.sub !== lobby.guestPlayerId) {
      res.status(403).json({ detail: "You are not in this lobby" }); return;
    }
    const oldMatchId = lobby.matchId;
    if (claims.sub === lobby.hostPlayerId && lobby.guestPlayerId) {
      await db.update(lobbies).set({ hostPlayerId: lobby.guestPlayerId, guestPlayerId: null, state: "OPEN", hostReady: false, guestReady: false, matchId: null, expiresAt: expiresAt() }).where(eq(lobbies.id, lobby.id));
    } else if (claims.sub === lobby.guestPlayerId) {
      await db.update(lobbies).set({ guestPlayerId: null, state: "OPEN", hostReady: false, guestReady: false, matchId: null, expiresAt: expiresAt() }).where(eq(lobbies.id, lobby.id));
    } else {
      await db.update(lobbies).set({ state: "CLOSED", hostReady: false, guestReady: false, matchId: null }).where(eq(lobbies.id, lobby.id));
    }
    if (oldMatchId) { const room = rooms.remove(oldMatchId); room?.stop(); }
    res.json({ ok: true, code: lobby.code });
  });

  api.post("/lobbies/:id/ready", async (req: Request, res: Response) => {
    const claims = auth(req);
    if (!claims) { res.status(401).json({ detail: "unauthorized" }); return; }
    const lobbyId = param(req, "id");
    const lobby = await db.query.lobbies.findFirst({ where: eq(lobbies.id, lobbyId) });
    if (!lobby) { res.status(404).json({ detail: "Lobby not found" }); return; }
    if (claims.sub !== lobby.hostPlayerId && claims.sub !== lobby.guestPlayerId) {
      res.status(403).json({ detail: "You are not in this lobby" }); return;
    }
    if (lobby.state !== "OPEN" && lobby.state !== "READY") {
      res.json(await serializeLobby(lobby)); return;
    }
    const ready = req.body?.ready !== false;
    if (claims.sub === lobby.hostPlayerId) lobby.hostReady = ready;
    else lobby.guestReady = ready;

    if (lobby.guestPlayerId && lobby.hostReady && lobby.guestReady && !lobby.matchId) {
      const puzzle = puzzleForIndex(rooms.roomCount);
      const [match] = await db.insert(matches).values({ lobbyId: lobby.id, puzzleId: puzzle.id }).returning();
      if (match) {
        lobby.matchId = match.id;
        lobby.state = "STARTED";
        const hostRow = await db.query.players.findFirst({ where: eq(players.id, lobby.hostPlayerId) });
        const guestRow = await db.query.players.findFirst({ where: eq(players.id, lobby.guestPlayerId) });
        const room = rooms.createRoom(match.id, puzzle);
        room.ensurePlayer(lobby.hostPlayerId, hostRow?.displayName ?? "Host");
        room.ensurePlayer(lobby.guestPlayerId, guestRow?.displayName ?? "Guest");
      }
    } else {
      lobby.state = lobby.hostReady || lobby.guestReady ? "READY" : "OPEN";
    }
    await db.update(lobbies).set({ hostReady: lobby.hostReady, guestReady: lobby.guestReady, state: lobby.state, matchId: lobby.matchId }).where(eq(lobbies.id, lobby.id));
    res.json(await serializeLobby(lobby));
  });

  return api;
}
