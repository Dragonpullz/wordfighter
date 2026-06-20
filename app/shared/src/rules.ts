import type { Cell, Direction, ScoreBreakdown, Submission, Vec2 } from "./types.js";
import { DIRECTION_VECTORS, GRID_SIZE, RARITY } from "./constants.js";

export const DIRECTIONS: readonly Direction[] = [
  "UP",
  "UP_RIGHT",
  "RIGHT",
  "DOWN_RIGHT",
  "DOWN",
  "DOWN_LEFT",
  "LEFT",
  "UP_LEFT",
  "STOP",
];

export function isDirection(value: unknown): value is Direction {
  return typeof value === "string" && (DIRECTIONS as readonly string[]).includes(value);
}

/** Clamp a continuous position to the playable grid bounds (0.25 – 9.75). */
export function clampPosition(x: number, y: number): Vec2 {
  return {
    x: Math.min(GRID_SIZE - 0.25, Math.max(0.25, x)),
    y: Math.min(GRID_SIZE - 0.25, Math.max(0.25, y)),
  };
}

/** Advance a position by `direction` for `dt` seconds at `speed` cells/sec. */
export function step(pos: Vec2, direction: Direction, speed: number, dt: number): Vec2 {
  const v = DIRECTION_VECTORS[direction];
  return clampPosition(pos.x + v.x * speed * dt, pos.y + v.y * speed * dt);
}

export function distance(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** True when a cell coordinate lies inside the letter grid. */
export function isGridCell(x: number, y: number): boolean {
  return x >= 0 && x < GRID_SIZE && y >= 0 && y < GRID_SIZE;
}

/** Two grid cells are path-adjacent when they touch (including diagonally). */
export function isAdjacent(a: Cell, b: Cell): boolean {
  const dx = Math.abs(a.x - b.x);
  const dy = Math.abs(a.y - b.y);
  return dx <= 1 && dy <= 1 && dx + dy > 0;
}

/** Push a player position by a direction for `cells` distance. */
export function pushPosition(pos: Vec2, direction: Direction, cells: number): Vec2 {
  const v = DIRECTION_VECTORS[direction];
  return clampPosition(pos.x + v.x * cells, pos.y + v.y * cells);
}

// ---------- Path building (identical logic to POC update_path) ----------

function cellEq(a: Cell, b: Cell): boolean {
  return a.x === b.x && a.y === b.y;
}

function cellInList(list: Cell[], c: Cell): boolean {
  return list.some((item) => cellEq(item, c));
}

/**
 * Attempt to extend or backtrack a player's word path after entering a new
 * cell. Returns true if the path was modified.
 */
export function updatePath(path: Cell[], entered: Cell): boolean {
  if (!isGridCell(entered.x, entered.y)) return false;

  if (path.length === 0) {
    path.push(entered);
    return true;
  }
  // Backtrack: re-entering the second-to-last cell removes the last cell.
  if (path.length >= 2) {
    const prev = path[path.length - 2]!;
    if (cellEq(entered, prev)) {
      path.pop();
      return true;
    }
  }
  // No revisiting cells already in the path.
  if (cellInList(path, entered)) return false;

  // Must be adjacent to the last cell.
  const last = path[path.length - 1]!;
  if (!isAdjacent(last, entered)) return false;

  path.push(entered);
  return true;
}

/** Read the word formed by a path on a grid. */
export function pathWord(path: Cell[], grid: string[][]): string {
  return path.map((c) => grid[c.y]![c.x]!).join("");
}

// ---------- Scoring (mirrors POC domain.py validate_submission) ----------

export function scoreWord(word: string): ScoreBreakdown {
  const lengthPoints = word.length * 100;
  let raritySum = 0;
  for (const ch of word) {
    raritySum += RARITY[ch] ?? 0;
  }
  const rarityBonus = Math.min(100, raritySum);
  return { lengthPoints, rarityBonus, total: lengthPoints + rarityBonus };
}

export function validateSubmission(
  word: string,
  path: Cell[],
  acceptedWords: ReadonlySet<string>,
  previousWords: readonly string[],
): Submission {
  if (word.length < 3) {
    return { word, path: [...path], valid: false, score: 0, breakdown: null, reason: "TOO_SHORT" };
  }
  if (!acceptedWords.has(word)) {
    return { word, path: [...path], valid: false, score: 0, breakdown: null, reason: "NOT_IN_DICTIONARY" };
  }
  if (previousWords.includes(word)) {
    return { word, path: [...path], valid: false, score: 0, breakdown: null, reason: "DUPLICATE_SUBMISSION" };
  }
  const breakdown = scoreWord(word);
  return { word, path: [...path], valid: true, score: breakdown.total, breakdown, reason: null };
}

/** Compare two players' best submissions by word length only. Returns >0 if a wins, <0 if b wins, 0 if tied. */
export function comparePlayers(
  aBest: Submission | null,
  bBest: Submission | null,
): number {
  const aLen = aBest ? aBest.word.length : 0;
  const bLen = bBest ? bBest.word.length : 0;
  return aLen - bLen;
}
