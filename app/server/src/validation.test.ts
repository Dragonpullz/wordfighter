import test from "node:test";
import assert from "node:assert/strict";
import { normalizeDisplayName, normalizeRoomId } from "./validation.js";

test("normalizeDisplayName trims and sanitizes input", () => {
  assert.equal(normalizeDisplayName("  Alice  "), "Alice");
  assert.equal(normalizeDisplayName("A\nline"), "Aline");
  assert.equal(normalizeDisplayName("\u0000bad"), "bad");
  assert.equal(normalizeDisplayName("  "), null);
});

test("normalizeRoomId rejects malformed room identifiers", () => {
  assert.equal(normalizeRoomId("match-123"), "match-123");
  assert.equal(normalizeRoomId("room/123"), null);
  assert.equal(normalizeRoomId(""), null);
});
