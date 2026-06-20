export type Direction =
  | "UP"
  | "UP_RIGHT"
  | "RIGHT"
  | "DOWN_RIGHT"
  | "DOWN"
  | "DOWN_LEFT"
  | "LEFT"
  | "UP_LEFT"
  | "STOP";

export type ItemType = "PICKAXE" | "STUN_BOMB" | "SPEED_BOOTS";

export type Phase =
  | "WAITING"
  | "COUNTDOWN"
  | "PLAYING"
  | "TIEBREAKER"
  | "RESULTS"
  | "ABANDONED";

export interface Vec2 {
  x: number;
  y: number;
}

export interface Cell {
  x: number;
  y: number;
}

export interface ScoreBreakdown {
  lengthPoints: number;
  rarityBonus: number;
  total: number;
}

export interface Submission {
  word: string;
  path: Cell[];
  valid: boolean;
  score: number;
  breakdown: ScoreBreakdown | null;
  reason: string | null;
}

export interface WorldItemSnapshot {
  id: string;
  type: ItemType;
  x: number;
  y: number;
}

export interface PuzzleSnapshot {
  id: string;
  grid: string[][];
  width: number;
  height: number;
  targetLength: number;
  itemSpawns: Cell[];
}

export interface PlayerSnapshot {
  id: string;
  name: string;
  x: number;
  y: number;
  facing: Direction;
  moving: boolean;
  path: Cell[];
  pathRevision: number;
  tracing: boolean;
  candidate: string;
  best: Submission | null;
  score: number;
  heldItem: ItemType | null;
  stunnedMs: number;
  hastedMs: number;
  lockedIn: boolean;
  connected: boolean;
  strikes: number;
}

export interface MatchSnapshot {
  phase: Phase;
  roundNumber: number;
  endsAt: number | null;
  puzzle: PuzzleSnapshot;
  players: Record<string, PlayerSnapshot>;
  worldItems: WorldItemSnapshot[];
}

export interface RoundResult {
  winnerId: string | null;
  abandoned: boolean;
  targetWord: string;
  targetPath: Cell[];
  players: Record<string, { name: string; best: Submission | null; score: number }>;
}
