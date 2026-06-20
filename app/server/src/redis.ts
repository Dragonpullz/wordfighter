import { Redis } from "ioredis";
import { env } from "./env.js";

/**
 * Two dedicated connections are required for the Socket.io Redis adapter
 * (one publisher, one subscriber). A third general-purpose client backs
 * matchmaking/lobby state.
 */
export const pubClient = new Redis(env.redisUrl, { lazyConnect: true });
export const subClient = pubClient.duplicate();
export const redis = new Redis(env.redisUrl, { lazyConnect: true });

export async function connectRedis(): Promise<void> {
  await Promise.all([pubClient.connect(), subClient.connect(), redis.connect()]);
}
