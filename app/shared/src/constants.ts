import type { Direction } from "./types.js";

/**
 * Side length of the square letter grid (cells are 0..GRID_SIZE-1).
 *
 * This is the single source of truth for grid size, shared by the server
 * generator, the movement/bounds rules, and the client renderer (cell pitch +
 * letter layout all derive from it). Change this one value and rebuild to run
 * the whole game at a different size; puzzle generation scales automatically
 * (filler, spawns, and the difficulty/profanity gates all adapt). For ad-hoc
 * testing at other sizes without changing the live game, call
 * `generatePuzzleAtSize(target, size)` from the puzzle module.
 */
export const GRID_SIZE = 10;

/** Authoritative simulation cadence. Overridable via server env. */
export const DEFAULT_TICK_RATE_HZ = 20;
export const DEFAULT_SNAPSHOT_RATE_HZ = 10;

/** Base movement speed in cells per second. */
export const BASE_CELLS_PER_SECOND = 4;

/** Speed Boots multiplier while hasted. */
export const HASTE_MULTIPLIER = 1.35;

/** Speed Boots haste duration in milliseconds. */
export const HASTE_DURATION_MS = 4000;

/** Stun Bomb stun duration in milliseconds. */
export const STUN_DURATION_MS = 1250;

/** Pickaxe swing delay before hit-scan in seconds. */
export const RAY_DELAY_S = 0.4;

/** Stun Bomb detonation delay in seconds. */
export const BOMB_DELAY_S = 1.0;

/** Stun Bomb blast radius in cells. */
export const BOMB_RADIUS = 1.5;

/** Pickaxe max range and width for hit-scan. */
export const RAY_RANGE = 5;
export const RAY_WIDTH = 0.65;

/** Push distance in cells for Pickaxe. */
export const PUSH_DISTANCE = 2;

/** Pickup radius for world items. */
export const PICKUP_RADIUS = 0.55;

/** Maximum world items at once. */
export const MAX_WORLD_ITEMS = 2;

/** Item spawn timing (seconds). */
export const ITEM_SPAWN_DELAY_INITIAL_S = 6;
export const ITEM_SPAWN_MIN_S = 8;
export const ITEM_SPAWN_MAX_S = 12;

/** Disconnect deadline in seconds before a room is abandoned. */
export const DISCONNECT_DEADLINE_S = 15;

/** Tiebreaker: max strikes before elimination. */
export const TIE_MAX_STRIKES = 2;

/** Letter rarity bonus table. */
export const RARITY: Record<string, number> = {
  J: 8, Q: 10, X: 8, Z: 10, K: 5, V: 4, W: 4, Y: 3, F: 3,
};

const DIAGONAL = Math.SQRT1_2;

/**
 * Unit movement vectors. Eight-direction (diagonal) movement is the standard
 * ruleset; diagonals are normalized so diagonal speed matches cardinal speed.
 */
export const DIRECTION_VECTORS: Record<Direction, Vec2Literal> = {
  UP: { x: 0, y: -1 },
  UP_RIGHT: { x: DIAGONAL, y: -DIAGONAL },
  RIGHT: { x: 1, y: 0 },
  DOWN_RIGHT: { x: DIAGONAL, y: DIAGONAL },
  DOWN: { x: 0, y: 1 },
  DOWN_LEFT: { x: -DIAGONAL, y: DIAGONAL },
  LEFT: { x: -1, y: 0 },
  UP_LEFT: { x: -DIAGONAL, y: -DIAGONAL },
  STOP: { x: 0, y: 0 },
};

type Vec2Literal = { x: number; y: number };
