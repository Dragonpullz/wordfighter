const CONTROL_CHARS_PATTERN = /[\u0000-\u001F\u007F]/g;
const ROOM_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export function normalizeDisplayName(input: unknown, maxLength = 20): string | null {
  if (typeof input !== "string") return null;
  const normalized = input.replace(CONTROL_CHARS_PATTERN, "").trim();
  if (!normalized) return null;
  return normalized.slice(0, maxLength);
}

export function normalizeRoomId(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const normalized = input.trim();
  if (!normalized || normalized.length > 64 || !ROOM_ID_PATTERN.test(normalized)) return null;
  return normalized;
}
