import test from "node:test";
import assert from "node:assert/strict";
import { Room } from "./room.js";
import type { PuzzleManifest } from "./puzzles.js";

function createRoom() {
  const io = {
    to: () => ({ emit: () => undefined }),
    in: () => ({ fetchSockets: async () => [] }),
  } as any;

  const puzzle: PuzzleManifest = {
    id: "test-puzzle",
    seed: 1,
    grid: [["A", "B"], ["C", "D"]],
    targetWord: "AB",
    targetPath: [{ x: 0, y: 0 }, { x: 1, y: 0 }],
    acceptedWords: new Set(["AB", "AC", "BD"]),
    itemSpawns: [],
    playerSpawns: [{ x: 0.5, y: 0.5 }, { x: 1.5, y: 1.5 }],
    checksum: "test",
  };

  return new Room(io, "room-1", puzzle);
}

test("resetForRematch keeps cumulative scores for each player", () => {
  const room = createRoom();
  room.ensurePlayer("p1", "One");
  room.ensurePlayer("p2", "Two");

  const p1 = (room as any).players.get("p1");
  const p2 = (room as any).players.get("p2");
  p1.score = 420;
  p2.score = 780;

  (room as any).resetForRematch();

  assert.equal(p1.score, 420);
  assert.equal(p2.score, 780);
});

test("submitPath clears the active path state", () => {
  const room = createRoom();
  room.ensurePlayer("p1", "One");

  const p = (room as any).players.get("p1");
  (room as any).phase = "PLAYING";
  p.path = [{ x: 0, y: 0 }];
  p.pathRevision = 7;
  p.tracing = true;

  room.submitPath("p1", 7);

  assert.deepEqual(p.path, []);
  assert.equal(p.tracing, false);
});
