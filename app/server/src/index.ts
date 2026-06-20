import { createServer } from "node:http";
import express from "express";
import { env } from "./env.js";
import { createApi } from "./http.js";
import { connectRedis } from "./redis.js";
import { db, pingDatabase } from "./db/client.js";
import { puzzles } from "./db/schema.js";
import { RoomManager } from "./game/manager.js";
import { createSocketServer, registerSocketHandlers } from "./socket.js";
import { PUZZLES, puzzlePublicDict } from "./game/puzzles.js";

async function seedPuzzles(): Promise<void> {
  for (const p of PUZZLES) {
    await db.insert(puzzles).values({
      id: p.id,
      payload: puzzlePublicDict(p),
      checksum: p.checksum,
    }).onConflictDoNothing();
  }
  console.log(`[server] seeded ${PUZZLES.length} puzzles`);
}

async function main(): Promise<void> {
  // Fail fast if backing services are unreachable.
  await pingDatabase();
  await connectRedis();
  await seedPuzzles();

  const app = express();
  app.use(express.json());

  const httpServer = createServer(app);
  const io = createSocketServer(httpServer);
  const rooms = new RoomManager(io);

  app.use("/api/v1", createApi(rooms));
  registerSocketHandlers(io, rooms);

  httpServer.listen(env.serverPort, () => {
    console.log(`[server] listening on :${env.serverPort} (${env.nodeEnv})`);
  });

  const shutdown = () => {
    console.log("[server] shutting down");
    rooms.shutdown();
    io.close();
    httpServer.close(() => process.exit(0));
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch((error) => {
  console.error("[server] fatal startup error", error);
  process.exit(1);
});
