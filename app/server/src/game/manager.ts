import { Room } from "./room.js";
import { puzzleForIndex, type PuzzleManifest } from "./puzzles.js";
import type { GameServer } from "../net.js";

/**
 * Owns the room actors living in THIS process. In the scaled topology each room
 * is authoritative on exactly one node; matchmaking (via Redis) decides which
 * node owns a given room.
 */
export class RoomManager {
  private readonly io: GameServer;
  private readonly rooms = new Map<string, Room>();
  private counter = 0;

  constructor(io: GameServer) {
    this.io = io;
  }

  get roomCount(): number { return this.counter; }

  /** Create a room with an explicit puzzle (used by lobby ready / solo). */
  createRoom(roomId: string, puzzle: PuzzleManifest): Room {
    let room = this.rooms.get(roomId);
    if (room) return room;
    this.counter++;
    room = new Room(this.io, roomId, puzzle);
    room.setCleanupCallback(() => { room!.stop(); this.rooms.delete(roomId); });
    this.rooms.set(roomId, room);
    return room;
  }

  /** Get-or-create with an auto-selected puzzle (fallback for dev). */
  getOrCreate(roomId: string): Room {
    let room = this.rooms.get(roomId);
    if (!room) {
      const puzzle = puzzleForIndex(this.counter++);
      room = new Room(this.io, roomId, puzzle);
      room.setCleanupCallback(() => { room!.stop(); this.rooms.delete(roomId); });
      this.rooms.set(roomId, room);
    }
    return room;
  }

  get(roomId: string): Room | undefined {
    return this.rooms.get(roomId);
  }

  remove(roomId: string): Room | undefined {
    const room = this.rooms.get(roomId);
    if (room) this.rooms.delete(roomId);
    return room;
  }

  shutdown(): void {
    for (const room of this.rooms.values()) room.stop();
    this.rooms.clear();
  }
}
