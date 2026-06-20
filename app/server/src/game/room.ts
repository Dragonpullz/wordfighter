import { randomUUID } from "node:crypto";
import {
  BASE_CELLS_PER_SECOND,
  HASTE_MULTIPLIER,
  HASTE_DURATION_MS,
  STUN_DURATION_MS,
  RAY_DELAY_S,
  BOMB_DELAY_S,
  BOMB_RADIUS,
  RAY_RANGE,
  RAY_WIDTH,
  PUSH_DISTANCE,
  PICKUP_RADIUS,
  MAX_WORLD_ITEMS,
  ITEM_SPAWN_DELAY_INITIAL_S,
  ITEM_SPAWN_MIN_S,
  ITEM_SPAWN_MAX_S,
  DISCONNECT_DEADLINE_S,
  TIE_MAX_STRIKES,
  DIRECTION_VECTORS,
  step,
  distance,
  updatePath,
  pathWord,
  validateSubmission,
  comparePlayers,
  pushPosition,
  clampPosition,
  type Direction,
  type ItemType,
  type MatchSnapshot,
  type PlayerSnapshot,
  type Phase,
  type Cell,
  type Submission,
  type RoundResult,
  type ServerToClientEvents,
} from "@word-fighter/shared";
import { env } from "../env.js";
import type { GameServer } from "../net.js";
import { type PuzzleManifest, puzzlePublicDict, puzzleForIndex } from "./puzzles.js";

// ---------- Seeded RNG -------------------------------------------------------

class SeededRng {
  private state: number;
  constructor(seed: number) { this.state = seed; }
  next(): number {
    this.state = (this.state * 1103515245 + 12345) & 0x7fffffff;
    return this.state / 0x7fffffff;
  }
  choice<T>(arr: readonly T[]): T { return arr[Math.floor(this.next() * arr.length)]!; }
  uniform(min: number, max: number): number { return min + this.next() * (max - min); }
}

// ---------- Internal state ---------------------------------------------------

interface PlayerState {
  id: string;
  name: string;
  x: number;
  y: number;
  facing: Direction;
  movement: Direction;
  inputSequence: number;
  path: Cell[];
  pathRevision: number;
  tracing: boolean;
  submissions: Submission[];
  roundScore: number;
  score: number;
  heldItem: ItemType | null;
  stunnedUntil: number;
  hastedUntil: number;
  lockedIn: boolean;
  connected: boolean;
  disconnectDeadline: number | null;
  strikes: number;
}

interface WorldItem {
  id: string;
  type: ItemType;
  x: number;
  y: number;
}

interface PendingEffect {
  at: number;
  type: "RAY" | "BOMB";
  sourceId: string;
  direction?: Direction;
  target?: { x: number; y: number };
}

// ---------- Room actor -------------------------------------------------------

export class Room {
  readonly id: string;
  private readonly io: GameServer;
  private readonly players = new Map<string, PlayerState>();
  private phase: Phase = "WAITING";
  private roundNumber = 1;
  private sequence = 0;

  private phaseEndsAt = 0;
  private roundEndsAt = 0;
  private nextSnapshot = 0;
  private nextItemSpawn = 0;
  private itemCounter = 0;
  private worldItems: WorldItem[] = [];
  private pendingEffects: PendingEffect[] = [];
  private rng: SeededRng;

  private tieBeat: { id: string; action: Direction; deadline: number; windowMs: number } | null = null;
  private tieInputs = new Map<string, Direction>();
  private rematchReady = new Set<string>();

  private puzzle: PuzzleManifest;
  private tickTimer: NodeJS.Timeout | null = null;
  private cleanupTimer: NodeJS.Timeout | null = null;
  private lastTick = 0;
  private onCleanup: (() => void) | null = null;

  constructor(io: GameServer, id: string, puzzle: PuzzleManifest) {
    this.io = io;
    this.id = id;
    this.puzzle = puzzle;
    this.rng = new SeededRng(puzzle.seed);
  }

  hasPlayer(playerId: string): boolean { return this.players.has(playerId); }

  ensurePlayer(playerId: string, name: string): void {
    if (this.players.has(playerId)) return;
    const idx = this.players.size;
    const sp = this.puzzle.playerSpawns[idx] ?? { x: 1.5, y: 4.5 };
    this.players.set(playerId, {
      id: playerId, name, x: sp.x, y: sp.y,
      facing: "RIGHT", movement: "STOP", inputSequence: 0,
      path: [], pathRevision: 0, tracing: false,
      submissions: [], roundScore: 0, score: 0, heldItem: null,
      stunnedUntil: 0, hastedUntil: 0,
      lockedIn: false, connected: false,
      disconnectDeadline: null, strikes: 0,
    });
  }

  connect(playerId: string): void {
    const p = this.players.get(playerId);
    if (!p) return;
    p.connected = true;
    p.movement = "STOP";
    p.inputSequence = 0;
    p.disconnectDeadline = null;
    if (this.phase === "WAITING" && [...this.players.values()].every((pl) => pl.connected)) {
      this.beginCountdown();
    }
    this.start();
  }

  disconnect(playerId: string): void {
    const p = this.players.get(playerId);
    if (!p) return;
    p.connected = false;
    p.movement = "STOP";
    p.disconnectDeadline = performance.now() + DISCONNECT_DEADLINE_S * 1000;
  }

  // ---- Input handlers -------------------------------------------------------

  setMovement(playerId: string, seq: number, dir: Direction): void {
    const p = this.players.get(playerId);
    if (!p || seq < p.inputSequence) return;
    p.inputSequence = seq;
    p.movement = dir;
    if (dir !== "STOP") p.facing = dir;
  }

  toggleTrace(playerId: string): void {
    const p = this.players.get(playerId);
    if (!p || this.phase !== "PLAYING" || performance.now() < p.stunnedUntil) return;
    if (!p.tracing) {
      p.path = [];
      p.pathRevision++;
      p.tracing = true;
      updatePath(p.path, { x: Math.floor(p.x), y: Math.floor(p.y) });
      this.sendTo(playerId, "pathChanged", { path: p.path, pathRevision: p.pathRevision, tracing: true });
      return;
    }
    const word = pathWord(p.path, this.puzzle.grid);
    const result = validateSubmission(word, p.path, this.puzzle.acceptedWords, p.submissions.map((s) => s.word));
    if (result.valid) {
      p.roundScore += result.score;
      p.score += result.score;
    }
    p.submissions.push(result);
    p.path = [];
    p.pathRevision++;
    p.tracing = false;
    this.sendTo(playerId, "pathChanged", { path: [], pathRevision: p.pathRevision, tracing: false });
    this.sendTo(playerId, "submissionResolved", { submission: result });
  }

  submitPath(playerId: string, expectedRevision: number): void {
    const p = this.players.get(playerId);
    if (!p || this.phase !== "PLAYING" || performance.now() < p.stunnedUntil) return;
    if (expectedRevision !== p.pathRevision) {
      this.sendTo(playerId, "protocolError", { code: "STALE_PATH", message: "Path changed before submission" });
      return;
    }
    const word = pathWord(p.path, this.puzzle.grid);
    const result = validateSubmission(word, p.path, this.puzzle.acceptedWords, p.submissions.map((s) => s.word));
    if (result.valid) {
      p.roundScore += result.score;
      p.score += result.score;
    }
    p.submissions.push(result);
    p.path = [];
    p.pathRevision++;
    p.tracing = false;
    this.sendTo(playerId, "pathChanged", { path: [], pathRevision: p.pathRevision, tracing: false });
    this.sendTo(playerId, "submissionResolved", { submission: result });
  }

  clearPath(playerId: string): void {
    const p = this.players.get(playerId);
    if (!p) return;
    p.path = [];
    p.pathRevision++;
    p.tracing = false;
    this.sendTo(playerId, "pathChanged", { path: [], pathRevision: p.pathRevision, tracing: false });
  }

  useItem(playerId: string, direction?: Direction): void {
    const p = this.players.get(playerId);
    if (!p || this.phase !== "PLAYING" || !p.heldItem) return;
    const dir = direction && direction !== "STOP" ? direction : p.facing;
    if (dir === "STOP") return;
    const itemType = p.heldItem;
    p.heldItem = null;
    const now = performance.now();
    this.broadcast("itemUsed", { playerId: p.id, itemType, direction: dir });
    if (itemType === "SPEED_BOOTS") {
      p.hastedUntil = now + HASTE_DURATION_MS;
      this.broadcast("effectApplied", { playerId: p.id, effect: "HASTED", durationMs: HASTE_DURATION_MS });
    } else if (itemType === "PICKAXE") {
      this.pendingEffects.push({ at: now + RAY_DELAY_S * 1000, type: "RAY", sourceId: p.id, direction: dir });
    } else {
      const v = DIRECTION_VECTORS[dir];
      const target = clampPosition(p.x + v.x * 4, p.y + v.y * 4);
      this.pendingEffects.push({ at: now + BOMB_DELAY_S * 1000, type: "BOMB", sourceId: p.id, target });
    }
  }

  tiebreakerInput(playerId: string, beatId: string, action: Direction): void {
    if (this.phase !== "TIEBREAKER" || !this.tieBeat) return;
    if (beatId !== this.tieBeat.id || this.tieInputs.has(playerId)) return;
    this.tieInputs.set(playerId, action);
  }

  rematchVote(playerId: string): void {
    if (this.phase !== "RESULTS") return;
    this.rematchReady.add(playerId);
    if (this.rematchReady.size === this.players.size) this.resetForRematch();
  }

  // ---- Phase transitions ----------------------------------------------------

  private beginCountdown(): void {
    this.phase = "COUNTDOWN";
    this.phaseEndsAt = performance.now() + env.countdownSeconds * 1000;
  }

  private beginRound(): void {
    this.phase = "PLAYING";
    this.roundEndsAt = performance.now() + env.roundSeconds * 1000;
    this.nextItemSpawn = performance.now() + ITEM_SPAWN_DELAY_INITIAL_S * 1000;
    for (const p of this.players.values()) {
      p.submissions = [];
      p.roundScore = 0;
      p.path = [];
      p.pathRevision++;
      p.tracing = false;
    }
    this.broadcast("phaseChanged", { phase: this.phase, endsAt: this.wallDeadline(this.roundEndsAt) });
  }

  private finishRound(): void {
    const all = [...this.players.values()];
    if (all.length === 1) { this.complete(all[0]!.id); return; }
    const [a, b] = all as [PlayerState, PlayerState];
    const cmp = comparePlayers(best(a), best(b));
    if (cmp !== 0) {
      this.complete(cmp > 0 ? a.id : b.id);
      return;
    }
    // Secondary tiebreaker: cumulative score
    if (a.score !== b.score) {
      this.complete(a.score > b.score ? a.id : b.id);
      return;
    }
    // Final tiebreaker: reaction minigame
    this.phase = "TIEBREAKER";
    for (const p of this.players.values()) p.movement = "STOP";
    this.broadcast("phaseChanged", { phase: this.phase });
    this.startTieBeat();
  }

  private startTieBeat(): void {
    const active = [...this.players.values()].filter((p) => p.strikes < TIE_MAX_STRIKES);
    if (active.length === 1) { this.complete(active[0]!.id); return; }
    const dirs = (Object.keys(DIRECTION_VECTORS) as Direction[]).filter((d) => d !== "STOP");
    const action = this.rng.choice(dirs);
    const beatNum = [...this.players.values()].reduce((s, p) => s + p.strikes, 0) + this.sequence % 5;
    const windowMs = Math.max(450, (1.0 - beatNum * 0.05) * 1000);
    this.tieBeat = { id: randomUUID(), action, deadline: performance.now() + windowMs, windowMs };
    this.tieInputs.clear();
    const strikes: Record<string, number> = {};
    for (const p of this.players.values()) strikes[p.id] = p.strikes;
    this.broadcast("tiebreakerBeat", { beatId: this.tieBeat.id, action, windowMs, strikes });
  }

  private tickTiebreaker(now: number): void {
    if (!this.tieBeat || now < this.tieBeat.deadline) return;
    const expected = this.tieBeat.action;
    const active = [...this.players.values()].filter((p) => p.strikes < TIE_MAX_STRIKES);
    const failed = active.filter((p) => this.tieInputs.get(p.id) !== expected);
    if (failed.length > 0 && failed.length < active.length) {
      for (const p of failed) p.strikes++;
    }
    this.tieBeat = null;
    setTimeout(() => { if (this.phase === "TIEBREAKER") this.startTieBeat(); }, 350);
  }

  private complete(winnerId: string): void {
    this.phase = "RESULTS";
    this.broadcast("roundResult", { result: this.resultPayload(winnerId) });
    this.scheduleCleanup();
  }

  private resetForRematch(): void {
    // Cancel pending room disposal since players opted to continue.
    if (this.cleanupTimer) { clearTimeout(this.cleanupTimer); this.cleanupTimer = null; }
    this.roundNumber++;
    this.puzzle = puzzleForIndex(this.roundNumber - 1);
    this.rng = new SeededRng(this.puzzle.seed);
    let idx = 0;
    for (const p of this.players.values()) {
      const sp = this.puzzle.playerSpawns[idx] ?? { x: 1.5, y: 4.5 };
      p.x = sp.x; p.y = sp.y;
      p.path = []; p.pathRevision++; p.tracing = false;
      p.submissions = []; p.roundScore = 0; p.heldItem = null;
      p.stunnedUntil = 0; p.hastedUntil = 0;
      p.lockedIn = false; p.strikes = 0;
      idx++;
    }
    this.worldItems = [];
    this.pendingEffects = [];
    this.rematchReady.clear();
    this.beginCountdown();
    this.broadcast("phaseChanged", {
      phase: this.phase,
      puzzle: puzzlePublicDict(this.puzzle),
      endsAt: this.wallDeadline(this.phaseEndsAt),
    });
  }

  // ---- Tick loop ------------------------------------------------------------

  private start(): void {
    if (this.tickTimer) return;
    this.lastTick = performance.now();
    this.tickTimer = setInterval(() => this.tick(), 1000 / env.tickRateHz);
  }

  stop(): void {
    if (this.tickTimer) clearInterval(this.tickTimer);
    this.tickTimer = null;
    if (this.cleanupTimer) clearTimeout(this.cleanupTimer);
    this.cleanupTimer = null;
  }

  /** Register a callback invoked when this room should be disposed. */
  setCleanupCallback(cb: () => void): void { this.onCleanup = cb; }

  /** Schedule room disposal after a grace period (lets clients receive results). */
  private scheduleCleanup(): void {
    if (this.cleanupTimer) return;
    this.cleanupTimer = setTimeout(() => {
      this.stop();
      this.onCleanup?.();
    }, 120_000); // 2 minutes grace for rematch voting
  }

  private tick(): void {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastTick) / 1000);
    this.lastTick = now;

    if (this.phase !== "RESULTS" && this.phase !== "WAITING") {
      const timedOut = [...this.players.values()].some(
        (p) => p.disconnectDeadline !== null && p.disconnectDeadline <= now,
      );
      if (timedOut) {
        this.phase = "ABANDONED";
        this.broadcast("roundResult", { result: this.resultPayload(null, true) });
        this.stop();
        this.onCleanup?.();
        return;
      }
    }

    if (this.phase === "COUNTDOWN" && now >= this.phaseEndsAt) {
      this.beginRound();
    } else if (this.phase === "PLAYING") {
      this.movePlayers(now, dt);
      this.resolveEffects(now);
      this.resolvePickups();
      if (now >= this.nextItemSpawn) this.spawnItem(now);
      if (now >= this.roundEndsAt) this.finishRound();
    } else if (this.phase === "TIEBREAKER") {
      this.tickTiebreaker(now);
    }

    const snapshotMs = 1000 / env.snapshotRateHz;
    if (now - this.nextSnapshot >= snapshotMs) {
      this.nextSnapshot = now;
      this.sequence++;
      this.io.to(this.id).emit("snapshot", { sequence: this.sequence, snapshot: this.snapshot() });
    }
  }

  private movePlayers(now: number, dt: number): void {
    for (const p of this.players.values()) {
      if (!p.connected || now < p.stunnedUntil || p.movement === "STOP") continue;
      const oldCell: Cell = { x: Math.floor(p.x), y: Math.floor(p.y) };
      const speed = BASE_CELLS_PER_SECOND * (now < p.hastedUntil ? HASTE_MULTIPLIER : 1);
      const moved = step(p, p.movement, speed, dt);
      p.x = moved.x;
      p.y = moved.y;
      const newCell: Cell = { x: Math.floor(p.x), y: Math.floor(p.y) };
      if (p.tracing && (newCell.x !== oldCell.x || newCell.y !== oldCell.y)) {
        updatePath(p.path, newCell);
        p.pathRevision++;
      }
    }
  }

  private resolvePickups(): void {
    for (const p of this.players.values()) {
      if (p.heldItem) continue;
      for (let i = this.worldItems.length - 1; i >= 0; i--) {
        const item = this.worldItems[i]!;
        if (distance(p, { x: item.x + 0.5, y: item.y + 0.5 }) < PICKUP_RADIUS) {
          p.heldItem = item.type;
          this.worldItems.splice(i, 1);
          this.broadcast("itemCollected", { playerId: p.id, itemId: item.id, itemType: item.type });
          break;
        }
      }
    }
  }

  private spawnItem(now: number): void {
    this.nextItemSpawn = now + this.rng.uniform(ITEM_SPAWN_MIN_S, ITEM_SPAWN_MAX_S) * 1000;
    if (this.worldItems.length >= MAX_WORLD_ITEMS) return;
    const occ = new Set(this.worldItems.map((i) => `${i.x},${i.y}`));
    const avail = this.puzzle.itemSpawns.filter((c) => !occ.has(`${c.x},${c.y}`));
    if (!avail.length) return;
    const spot = this.rng.choice(avail);
    const itemType = this.rng.choice(["PICKAXE", "STUN_BOMB", "SPEED_BOOTS"] as const);
    this.itemCounter++;
    const item: WorldItem = { id: `item-${this.itemCounter}`, type: itemType, x: spot.x, y: spot.y };
    this.worldItems.push(item);
    this.broadcast("itemSpawned", { item });
  }

  private resolveEffects(now: number): void {
    const ready = this.pendingEffects.filter((e) => e.at <= now);
    this.pendingEffects = this.pendingEffects.filter((e) => e.at > now);
    for (const effect of ready) {
      const source = this.players.get(effect.sourceId);
      if (!source) continue;
      for (const target of this.players.values()) {
        if (target.id === source.id) continue;
        if (effect.type === "BOMB" && effect.target) {
          if (distance(target, effect.target) <= BOMB_RADIUS) {
            target.stunnedUntil = Math.max(target.stunnedUntil, now + STUN_DURATION_MS);
            this.broadcast("effectApplied", { playerId: target.id, effect: "STUNNED", durationMs: STUN_DURATION_MS });
          }
        } else if (effect.type === "RAY" && effect.direction) {
          const v = DIRECTION_VECTORS[effect.direction];
          const dx = target.x - source.x;
          const dy = target.y - source.y;
          const along = dx * v.x + dy * v.y;
          const across = Math.abs(dx * v.y - dy * v.x);
          if (along >= 0 && along <= RAY_RANGE && across <= RAY_WIDTH) {
            const pushed = pushPosition(target, effect.direction, PUSH_DISTANCE);
            target.x = pushed.x;
            target.y = pushed.y;
            // Auto-cancel active trace since path is now broken
            if (target.tracing) {
              target.path = [];
              target.pathRevision++;
              target.tracing = false;
              this.sendTo(target.id, "pathChanged", { path: [], pathRevision: target.pathRevision, tracing: false });
            }
            this.broadcast("effectApplied", { playerId: target.id, effect: "PUSHED", durationMs: 400 });
          }
        }
      }
    }
  }

  // ---- Snapshots ------------------------------------------------------------

  snapshot(): MatchSnapshot {
    const now = performance.now();
    const players: Record<string, PlayerSnapshot> = {};
    for (const p of this.players.values()) {
      players[p.id] = {
        id: p.id, name: p.name, x: p.x, y: p.y, facing: p.facing,
        moving: p.movement !== "STOP" && p.connected,
        path: p.path, pathRevision: p.pathRevision, tracing: p.tracing,
        candidate: pathWord(p.path, this.puzzle.grid),
        best: best(p), score: p.score, heldItem: p.heldItem,
        stunnedMs: Math.max(0, Math.round(p.stunnedUntil - now)),
        hastedMs: Math.max(0, Math.round(p.hastedUntil - now)),
        lockedIn: p.lockedIn, connected: p.connected, strikes: p.strikes,
      };
    }
    const endsAt = this.phase === "PLAYING" ? this.wallDeadline(this.roundEndsAt)
      : this.phase === "COUNTDOWN" ? this.wallDeadline(this.phaseEndsAt) : null;
    return {
      phase: this.phase, roundNumber: this.roundNumber, endsAt,
      puzzle: puzzlePublicDict(this.puzzle), players,
      worldItems: this.worldItems.map((i) => ({ id: i.id, type: i.type, x: i.x, y: i.y })),
    };
  }

  private resultPayload(winnerId: string | null, abandoned = false): RoundResult {
    const players: Record<string, { name: string; best: Submission | null; score: number }> = {};
    for (const p of this.players.values()) players[p.id] = { name: p.name, best: best(p), score: p.score };
    return { winnerId, abandoned, targetWord: this.puzzle.targetWord, targetPath: this.puzzle.targetPath, players };
  }

  private wallDeadline(monoMs: number): number {
    return Date.now() + Math.max(0, monoMs - performance.now());
  }

  // ---- Broadcast helpers (typed via shared protocol) ------------------------

  private broadcast<K extends keyof ServerToClientEvents>(
    event: K, ...args: Parameters<ServerToClientEvents[K]>
  ): void {
    this.io.to(this.id).emit(event, ...args);
  }

  private sendTo<K extends keyof ServerToClientEvents>(
    playerId: string, event: K, ...args: Parameters<ServerToClientEvents[K]>
  ): void {
    this.io.in(this.id).fetchSockets().then((sockets) => {
      const s = sockets.find((sock) => sock.data.playerId === playerId);
      s?.emit(event, ...args);
    }).catch(() => {});
  }
}

function best(p: PlayerState): Submission | null {
  let b: Submission | null = null;
  for (const s of p.submissions) {
    if (!s.valid) continue;
    if (!b || s.word.length > b.word.length || (s.word.length === b.word.length && s.score > b.score)) b = s;
  }
  return b;
}
