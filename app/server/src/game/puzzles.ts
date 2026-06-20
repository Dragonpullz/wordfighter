import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { GRID_SIZE } from "@word-fighter/shared";
import type { Cell } from "@word-fighter/shared";

const __dirname = dirname(fileURLToPath(import.meta.url));

// ---------- Dictionary loading + trie ----------------------------------------

interface TrieNode {
  [key: string]: TrieNode | string | undefined;
  $?: string; // terminal marker = the full word
}

function loadWords(): string[] {
  const raw = readFileSync(join(__dirname, "data/words.txt"), "utf-8");
  const words: string[] = [];
  for (const line of raw.split("\n")) {
    const w = line.trim().toUpperCase();
    if (w && !w.startsWith("#") && /^[A-Z]+$/.test(w) && w.length >= 3) {
      words.push(w);
    }
  }
  return words;
}

function buildTrie(words: string[]): TrieNode {
  const root: TrieNode = {};
  for (const word of words) {
    let node = root;
    for (const ch of word) {
      node = (node[ch] ??= {}) as TrieNode;
    }
    node.$ = word;
  }
  return root;
}

const WORDS = loadWords();
const WORD_SET = new Set(WORDS);
const WORD_TRIE = buildTrie(WORDS);

export { WORDS, WORD_SET };

// ---------- Deterministic RNG (matches POC seed behaviour) -------------------

class SeededRng {
  private state: number;
  constructor(seed: number) {
    this.state = seed;
  }
  next(): number {
    // xorshift-style simplified PRNG matching Python's Random seed behaviour
    // well enough for deterministic grid fills.
    this.state = (this.state * 1103515245 + 12345) & 0x7fffffff;
    return this.state / 0x7fffffff;
  }
  choice<T>(arr: readonly T[]): T {
    return arr[Math.floor(this.next() * arr.length)]!;
  }
  uniform(min: number, max: number): number {
    return min + this.next() * (max - min);
  }
}

// ---------- Puzzle generation ------------------------------------------------

// ---------- Core puzzle-building principles -----------------------------------
//
// Adapted from mydocs/puzzlebuild.txt. NOTE: Word Fighter is an adjacency-trace
// ("Boggle"-style) game — players walk a gnome through 8-neighbour cells to spell
// words — NOT a straight-line word search. The principles below are the ones that
// genuinely transfer; the word-search-only levers (straight-line backtracking
// placement, directional balance, edge placement, intersection design) have no
// analogue here and are intentionally omitted.
//
//  1. Natural letter-frequency filler. Uniform-random letters scatter rare
//     letters (Q/X/Z/J) that act as landmarks and make the grid feel artificial.
//     We weight every cell by English letter frequency so the field reads like
//     scrambled English and rare letters stay scarce (but still possible, which
//     the rarity-bonus scoring rewards).
//  2. No inappropriate words. Random filler can spell offensive words by chance.
//     We reject any candidate grid whose traceable words intersect a blocklist.
//  3. Word density / richness. A barren grid is dull; we require a minimum count
//     of traceable words so the board always has things to find.
//  4. Difficulty arc. We require a spread of word lengths — plenty of short
//     words for early momentum plus at least one long word beyond the target —
//     so every board offers easy finds and a real challenge.
//  5. The hidden target stays the single longest findable word (length is the
//     only hint players get), so no traceable word may exceed the target length.

const TARGETS: readonly string[] = [
  "FIGHTER", "DUNGEON", "LETTERS", "WARRIOR", "PUZZLES", "VIKINGS",
  "SPELLING", "SWORDSMAN", "QUESTING", "SHIELDS", "WORDPLAY", "PLAYER",
];

// Principle 1 — English letter frequencies (per-mille), used to weight filler so
// the grid looks like natural scrambled English instead of uniform noise.
const LETTER_WEIGHTS: ReadonlyArray<readonly [string, number]> = [
  ["E", 127], ["T", 91], ["A", 82], ["O", 75], ["I", 70], ["N", 67], ["S", 63],
  ["H", 61], ["R", 60], ["D", 43], ["L", 40], ["U", 28], ["C", 28], ["M", 24],
  ["W", 24], ["F", 22], ["G", 20], ["Y", 20], ["P", 19], ["B", 15], ["V", 10],
  ["K", 8], ["J", 2], ["X", 2], ["Q", 1], ["Z", 1],
];
const WEIGHT_LETTERS = LETTER_WEIGHTS.map(([ch]) => ch);
const WEIGHT_CUMULATIVE: number[] = [];
const WEIGHT_TOTAL = (() => {
  let total = 0;
  for (const [, w] of LETTER_WEIGHTS) {
    total += w;
    WEIGHT_CUMULATIVE.push(total);
  }
  return total;
})();

/** Pick a filler letter weighted by English frequency (deterministic via rng). */
function pickLetter(rng: SeededRng): string {
  const r = rng.next() * WEIGHT_TOTAL;
  for (let i = 0; i < WEIGHT_CUMULATIVE.length; i++) {
    if (r < WEIGHT_CUMULATIVE[i]!) return WEIGHT_LETTERS[i]!;
  }
  return WEIGHT_LETTERS[WEIGHT_LETTERS.length - 1]!;
}

// Principle 2 — offensive words that must never be traceable on a published
// grid. Kept deliberately small and focused; matched against the full set of
// adjacency-traceable words so any orientation is caught.
const BLOCKLIST: ReadonlySet<string> = new Set([
  "ARSE", "CRAP", "DAMN", "TURD",
  "FUCK", "SHIT", "PISS", "COCK", "CUNT", "TWAT", "DICK", "PRICK",
  "SLUT", "WHORE", "BITCH", "BASTARD",
  "NIGGER", "NIGGA", "FAGGOT", "FAG", "SPIC", "KIKE", "CHINK", "WOP",
  "RAPE", "NAZI",
]);

// Principle 3/4 — richness + difficulty-arc thresholds the emergent word set
// (everything traceable on the grid) must satisfy.
const MIN_TOTAL_WORDS = 12;   // density: the board can't feel barren
const MIN_MEDIUM_WORDS = 4;   // arc: several mid-length finds (len >= 4)
const MIN_LONG_WORDS = 1;     // arc: at least one long find beyond the easy ones (len >= 5)

/** Principles 2-4: does the traceable word set make for a good board? */
function passesQuality(words: ReadonlySet<string>): boolean {
  let medium = 0;
  let long = 0;
  for (const w of words) {
    if (BLOCKLIST.has(w)) return false;          // principle 2
    if (w.length >= 4) medium++;
    if (w.length >= 5) long++;
  }
  return (
    words.size >= MIN_TOTAL_WORDS &&             // principle 3
    medium >= MIN_MEDIUM_WORDS &&                // principle 4
    long >= MIN_LONG_WORDS                        // principle 4
  );
}

const NEIGHBOR_OFFSETS: readonly Cell[] = [];
for (let dy = -1; dy <= 1; dy++) {
  for (let dx = -1; dx <= 1; dx++) {
    if (dx !== 0 || dy !== 0) (NEIGHBOR_OFFSETS as Cell[]).push({ x: dx, y: dy });
  }
}

function serpentinePath(size: number): Cell[] {
  const result: Cell[] = [];
  for (let y = 0; y < size; y++) {
    const forward = y % 2 === 0;
    for (let i = 0; i < size; i++) {
      result.push({ x: forward ? i : size - 1 - i, y });
    }
  }
  return result;
}

function enumerateWords(grid: string[][], size: number): Set<string> {
  const found = new Set<string>();
  const visit = (x: number, y: number, node: TrieNode, used: Set<string>) => {
    const child = node[grid[y]![x]!] as TrieNode | undefined;
    if (!child) return;
    if (child.$) found.add(child.$);
    const key = `${x},${y}`;
    used.add(key);
    for (const off of NEIGHBOR_OFFSETS) {
      const nx = x + off.x;
      const ny = y + off.y;
      if (nx >= 0 && nx < size && ny >= 0 && ny < size && !used.has(`${nx},${ny}`)) {
        visit(nx, ny, child, used);
      }
    }
    used.delete(key);
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      visit(x, y, WORD_TRIE, new Set());
    }
  }
  return found;
}

function canTrace(grid: string[][], word: string, size: number): Cell[] | null {
  const visit = (
    x: number, y: number, idx: number, used: Set<string>, path: Cell[],
  ): Cell[] | null => {
    if (grid[y]![x] !== word[idx]) return null;
    path.push({ x, y });
    if (idx === word.length - 1) return path;
    used.add(`${x},${y}`);
    for (const off of NEIGHBOR_OFFSETS) {
      const nx = x + off.x;
      const ny = y + off.y;
      if (nx >= 0 && nx < size && ny >= 0 && ny < size && !used.has(`${nx},${ny}`)) {
        const found = visit(nx, ny, idx + 1, used, path);
        if (found) return found;
      }
    }
    used.delete(`${x},${y}`);
    path.pop();
    return null;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const found = visit(x, y, 0, new Set(), []);
      if (found) return found;
    }
  }
  return null;
}

export interface PuzzleManifest {
  id: string;
  seed: number;
  grid: string[][];
  targetWord: string;
  targetPath: Cell[];
  acceptedWords: Set<string>;
  itemSpawns: Cell[];
  playerSpawns: Array<{ x: number; y: number }>;
  checksum: string;
}

export function puzzlePublicDict(p: PuzzleManifest): {
  id: string; grid: string[][]; width: number; height: number;
  targetLength: number; itemSpawns: Cell[];
} {
  return {
    id: p.id,
    grid: p.grid,
    width: p.grid[0]!.length,
    height: p.grid.length,
    targetLength: p.targetWord.length,
    itemSpawns: p.itemSpawns,
  };
}

function compilePuzzle(index: number, target: string, size: number = GRID_SIZE): PuzzleManifest {
  const seed = 7717 + index * 997;
  const rng = new SeededRng(seed);
  const serp = serpentinePath(size);

  let grid: string[][] | null = null;
  let accepted = new Set<string>();
  let tracedPath: Cell[] | null = null;

  for (let attempt = 0; attempt < 6000; attempt++) {
    const letters: string[] = [];
    for (let i = 0; i < size * size; i++) {
      letters.push(pickLetter(rng));
    }
    for (let i = 0; i < target.length && i < serp.length; i++) {
      const c = serp[i]!;
      letters[c.y * size + c.x] = target[i]!;
    }
    const candidateGrid: string[][] = [];
    for (let row = 0; row < size; row++) {
      candidateGrid.push(letters.slice(row * size, (row + 1) * size));
    }
    const candidateWords = enumerateWords(candidateGrid, size);
    const candidatePath = canTrace(candidateGrid, target, size);
    // Principle 5: target stays the single longest findable word.
    const longestSafe =
      !!candidatePath && ![...candidateWords].some((w) => w.length > target.length);
    // Principles 2-4: no offensive words, healthy density + difficulty arc.
    if (longestSafe && passesQuality(candidateWords)) {
      grid = candidateGrid;
      accepted = candidateWords;
      tracedPath = candidatePath;
      break;
    }
  }
  if (!grid || !tracedPath) {
    throw new Error(`Could not generate a principled puzzle for ${target}`);
  }
  accepted.add(target);

  const payload = JSON.stringify({ seed, grid, target, path: tracedPath }, Object.keys({ seed: 0, grid: 0, target: 0, path: 0 }).sort());
  const checksum = createHash("sha256").update(payload).digest("hex");

  // Spawns scale with the grid so they stay near the corners/sides at any size.
  const lo = Math.max(1, Math.round(size * 0.1));
  const hi = size - 1 - lo;
  const mid = Math.round(size / 2);
  return {
    id: `poc-${String(index + 1).padStart(2, "0")}-${target.toLowerCase()}`,
    seed,
    grid,
    targetWord: target,
    targetPath: tracedPath,
    acceptedWords: accepted,
    itemSpawns: [
      { x: lo, y: lo }, { x: hi, y: lo }, { x: lo, y: hi },
      { x: hi, y: hi }, { x: mid, y: lo }, { x: mid, y: hi },
    ],
    playerSpawns: [{ x: lo + 0.5, y: mid - 0.5 }, { x: hi + 0.5, y: mid + 0.5 }],
    checksum,
  };
}

export const PUZZLES: PuzzleManifest[] = TARGETS.map((t, i) => compilePuzzle(i, t));

export function puzzleForIndex(index: number): PuzzleManifest {
  return PUZZLES[index % PUZZLES.length]!;
}

/**
 * Generate a puzzle at an arbitrary grid size for testing/preview. The live game
 * uses the shared GRID_SIZE constant (via PUZZLES); this lets a dev script build
 * and inspect grids at any size on demand without changing the live constant.
 */
export function generatePuzzleAtSize(target: string, size: number, index = 0): PuzzleManifest {
  return compilePuzzle(index, target.toUpperCase(), size);
}
