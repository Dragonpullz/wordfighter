import { io, type Socket } from "socket.io-client";
import {
  PROTOCOL_VERSION,
  type ClientToServerEvents,
  type Direction,
  type MatchSnapshot,
  type RoundResult,
  type Submission,
  type ServerToClientEvents,
} from "@word-fighter/shared";

export interface AuthSession {
  accessToken: string;
  player: { id: string; displayName: string };
}

export interface LobbyPlayer { id: string; displayName: string; ready: boolean; isHost: boolean; }
export interface Lobby { id: string; code: string; state: string; players: LobbyPlayer[]; matchId: string | null; expiresAt: string; }

type GameClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

/**
 * Owns auth, lobby HTTP, and the authoritative Socket.io connection.
 * Exposes reactive state the render loop polls each frame.
 */
export class Connection {
  private socket: GameClientSocket | null = null;
  private inputSequence = 0;
  private listeners = new Set<() => void>();

  session: AuthSession | null = null;
  playerId: string | null = null;
  snapshot: MatchSnapshot | null = null;
  result: RoundResult | null = null;
  lastSubmission: Submission | null = null;
  tieBeat: { id: string; action: Direction; windowMs: number } | null = null;
  lobbyReset = false;
  status: "idle" | "connecting" | "connected" | "closed" | "error" = "idle";
  error: string | null = null;

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private notify(): void { this.listeners.forEach((fn) => fn()); }

  // ---- Auth -----------------------------------------------------------------

  async loginGuest(displayName?: string): Promise<AuthSession> {
    const body = displayName ? { displayName } : {};
    const session = await this.post<AuthSession>("/api/v1/auth/guest", body);
    this.session = session;
    return session;
  }

  // ---- Lobby ----------------------------------------------------------------

  async createLobby(): Promise<Lobby> {
    return this.post<Lobby>("/api/v1/lobbies", {}, this.token);
  }

  async createSolo(): Promise<Lobby> {
    return this.post<Lobby>("/api/v1/lobbies/solo", {}, this.token);
  }

  async joinLobby(code: string): Promise<Lobby> {
    return this.post<Lobby>(`/api/v1/lobbies/${encodeURIComponent(code)}/join`, {}, this.token);
  }

  async fetchLobby(id: string): Promise<Lobby> {
    return this.get<Lobby>(`/api/v1/lobbies/${id}`, this.token);
  }

  async leaveLobby(id: string): Promise<void> {
    await this.post<{ ok: boolean }>(`/api/v1/lobbies/${id}/leave`, {}, this.token);
  }

  async readyUp(id: string, ready: boolean): Promise<Lobby> {
    return this.post<Lobby>(`/api/v1/lobbies/${id}/ready`, { ready }, this.token);
  }

  // ---- WS connect -----------------------------------------------------------

  async connectToMatch(matchId: string): Promise<void> {
    this.status = "connecting";
    this.notify();
    const { ticket } = await this.post<{ ticket: string }>("/api/v1/auth/ws-ticket", {}, this.token);

    this.socket = io({
      path: "/socket.io",
      transports: ["websocket"],
      auth: { ticket, roomId: matchId, protocolVersion: PROTOCOL_VERSION },
    });

    this.socket.on("connected", (msg) => {
      this.playerId = msg.playerId;
      this.snapshot = msg.snapshot;
      this.status = "connected";
      this.notify();
    });

    this.socket.on("snapshot", (msg) => { this.snapshot = msg.snapshot; this.notify(); });

    this.socket.on("phaseChanged", (msg) => {
      if (msg.phase === "COUNTDOWN") { this.result = null; this.lastSubmission = null; this.tieBeat = null; }
      this.notify();
    });

    this.socket.on("pathChanged", () => { this.notify(); });

    this.socket.on("submissionResolved", (msg) => { this.lastSubmission = msg.submission; this.notify(); });

    this.socket.on("tiebreakerBeat", (msg) => {
      this.tieBeat = { id: msg.beatId, action: msg.action, windowMs: msg.windowMs };
      this.notify();
    });

    this.socket.on("roundResult", (msg) => { this.result = msg.result; this.tieBeat = null; this.notify(); });

    this.socket.on("lobbyReset", () => {
      this.snapshot = null; this.result = null; this.lobbyReset = true; this.notify();
    });

    this.socket.on("protocolError", (msg) => {
      this.error = msg.message ?? msg.code ?? "Protocol error"; this.notify();
    });

    this.socket.on("disconnect", () => { this.status = "closed"; this.notify(); });
  }

  // ---- Game actions ---------------------------------------------------------

  move(direction: Direction): void { this.socket?.emit("setMovement", { sequence: ++this.inputSequence, direction }); }
  toggleTrace(): void { this.socket?.emit("toggleTrace"); }
  submitPath(rev: number): void { this.socket?.emit("submitPath", { expectedPathRevision: rev }); }
  clearPath(): void { this.socket?.emit("clearPath"); }
  useItemAction(direction?: Direction): void { this.socket?.emit("useItem", { direction }); }
  sendTiebreakerInput(beatId: string, action: Direction): void { this.socket?.emit("tiebreakerInput", { beatId, action }); }
  rematchReady(): void { this.socket?.emit("rematchReady"); }

  closeSocket(): void {
    this.socket?.disconnect();
    this.socket = null;
    this.inputSequence = 0;
    this.playerId = null;
    this.snapshot = null;
    this.result = null;
    this.lastSubmission = null;
    this.tieBeat = null;
    this.lobbyReset = false;
    this.status = "idle";
    this.error = null;
  }

  private get token(): string { return this.session?.accessToken ?? ""; }

  private async post<T>(path: string, body: unknown, token?: string): Promise<T> {
    const response = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({ detail: response.statusText }));
      throw new Error(typeof err.detail === "string" ? err.detail : `Request failed: ${response.status}`);
    }
    return (await response.json()) as T;
  }

  private async get<T>(path: string, token?: string): Promise<T> {
    const response = await fetch(path, {
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({ detail: response.statusText }));
      throw new Error(typeof err.detail === "string" ? err.detail : `Request failed: ${response.status}`);
    }
    return (await response.json()) as T;
  }
}
