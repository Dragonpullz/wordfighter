import type {
  Cell,
  Direction,
  ItemType,
  MatchSnapshot,
  Phase,
  PuzzleSnapshot,
  RoundResult,
  Submission,
  WorldItemSnapshot,
} from "./types.js";

/** Bump whenever the wire format changes incompatibly. */
export const PROTOCOL_VERSION = 1;

/** Socket.io event names: client -> server. */
export interface ClientToServerEvents {
  setMovement: (msg: { sequence: number; direction: Direction }) => void;
  toggleTrace: () => void;
  submitPath: (msg: { expectedPathRevision: number }) => void;
  clearPath: () => void;
  useItem: (msg: { direction?: Direction }) => void;
  tiebreakerInput: (msg: { beatId: string; action: Direction }) => void;
  rematchReady: () => void;
}

/** Socket.io event names: server -> client. */
export interface ServerToClientEvents {
  connected: (msg: { playerId: string; snapshot: MatchSnapshot }) => void;
  snapshot: (msg: { sequence: number; snapshot: MatchSnapshot }) => void;
  phaseChanged: (msg: { phase: Phase; endsAt?: number; puzzle?: PuzzleSnapshot }) => void;
  pathChanged: (msg: { path: Cell[]; pathRevision: number; tracing: boolean }) => void;
  submissionResolved: (msg: { submission: Submission }) => void;
  itemSpawned: (msg: { item: WorldItemSnapshot }) => void;
  itemCollected: (msg: { playerId: string; itemId: string; itemType: ItemType }) => void;
  itemUsed: (msg: { playerId: string; itemType: ItemType; direction: Direction }) => void;
  effectApplied: (msg: { playerId: string; effect: string; durationMs: number }) => void;
  tiebreakerBeat: (msg: { beatId: string; action: Direction; windowMs: number; strikes: Record<string, number> }) => void;
  roundResult: (msg: { result: RoundResult }) => void;
  lobbyReset: () => void;
  protocolError: (msg: { code: string; message: string }) => void;
}

/** Handshake auth payload supplied by the client when opening the socket. */
export interface SocketAuth {
  ticket: string;
  roomId: string;
  protocolVersion: number;
}
