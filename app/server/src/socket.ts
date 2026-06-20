import { Server } from "socket.io";
import type { Server as HttpServer } from "node:http";
import { createAdapter } from "@socket.io/redis-adapter";
import { PROTOCOL_VERSION, isDirection, type SocketAuth } from "@word-fighter/shared";
import { pubClient, subClient } from "./redis.js";
import { ticketStore } from "./auth.js";
import type { RoomManager } from "./game/manager.js";
import type { GameServer, GameSocket } from "./net.js";
import { normalizeRoomId } from "./validation.js";

/** Create the Socket.io server with the Redis adapter attached. */
export function createSocketServer(http: HttpServer): GameServer {
  const io: GameServer = new Server(http, {
    path: "/socket.io",
    serveClient: false,
  });
  // Redis adapter: lets multiple server instances broadcast to a shared room.
  io.adapter(createAdapter(pubClient, subClient));
  return io;
}

/** Register connection handling once the room manager exists. */
export function registerSocketHandlers(io: GameServer, rooms: RoomManager): void {
  io.on("connection", (socket: GameSocket) => {
    const auth = socket.handshake.auth as Partial<SocketAuth>;
    if (auth.protocolVersion !== PROTOCOL_VERSION) {
      socket.emit("protocolError", { code: "VERSION", message: "Unsupported protocol version" });
      socket.disconnect(true);
      return;
    }
    const credentials = typeof auth.ticket === "string" ? ticketStore.consume(auth.ticket) : null;
    const roomId = normalizeRoomId(auth.roomId);
    if (!credentials || !roomId) {
      socket.emit("protocolError", { code: "AUTH", message: "Invalid ticket or room" });
      socket.disconnect(true);
      return;
    }

    const room = rooms.getOrCreate(roomId);
    room.ensurePlayer(credentials.playerId, credentials.name);
    socket.data.playerId = credentials.playerId;
    socket.data.roomId = roomId;
    void socket.join(roomId);

    room.connect(credentials.playerId);
    socket.emit("connected", { playerId: credentials.playerId, snapshot: room.snapshot() });

    socket.on("setMovement", (msg) => {
      if (!msg || typeof msg.sequence !== "number" || !isDirection(msg.direction)) return;
      room.setMovement(credentials.playerId, msg.sequence, msg.direction);
    });

    socket.on("toggleTrace", () => {
      room.toggleTrace(credentials.playerId);
    });

    socket.on("submitPath", (msg) => {
      if (!msg || typeof msg.expectedPathRevision !== "number") return;
      room.submitPath(credentials.playerId, msg.expectedPathRevision);
    });

    socket.on("clearPath", () => {
      room.clearPath(credentials.playerId);
    });

    socket.on("useItem", (msg) => {
      const dir = msg && isDirection(msg.direction) ? msg.direction : undefined;
      room.useItem(credentials.playerId, dir);
    });

    socket.on("tiebreakerInput", (msg) => {
      if (!msg || typeof msg.beatId !== "string" || !isDirection(msg.action)) return;
      room.tiebreakerInput(credentials.playerId, msg.beatId, msg.action);
    });

    socket.on("rematchReady", () => {
      room.rematchVote(credentials.playerId);
    });

    socket.on("disconnect", () => {
      room.disconnect(credentials.playerId);
    });
  });
}
