import jwt from "jsonwebtoken";
import { randomUUID } from "node:crypto";
import { env } from "./env.js";

export interface TokenClaims {
  sub: string;
  name: string;
}

export function createAccessToken(playerId: string, name: string): string {
  return jwt.sign({ sub: playerId, name }, env.jwtSecret, {
    expiresIn: `${env.accessTokenHours}h`,
  });
}

export function verifyAccessToken(token: string): TokenClaims | null {
  try {
    const decoded = jwt.verify(token, env.jwtSecret) as jwt.JwtPayload;
    if (typeof decoded.sub !== "string" || typeof decoded.name !== "string") return null;
    return { sub: decoded.sub, name: decoded.name };
  } catch {
    return null;
  }
}

/**
 * Single-use, short-lived WebSocket tickets. The browser exchanges its bearer
 * token for a ticket over HTTP, then presents the ticket in the socket
 * handshake. This keeps long-lived JWTs out of WebSocket URLs/logs.
 */
interface Ticket {
  playerId: string;
  name: string;
  expiresAt: number;
}

class TicketStore {
  private readonly tickets = new Map<string, Ticket>();
  private pruneTimer: NodeJS.Timeout | null = null;

  issue(playerId: string, name: string): string {
    const ticket = randomUUID();
    this.tickets.set(ticket, {
      playerId,
      name,
      expiresAt: Date.now() + env.wsTicketSeconds * 1000,
    });
    this.schedulePrune();
    return ticket;
  }

  consume(ticket: string): { playerId: string; name: string } | null {
    const entry = this.tickets.get(ticket);
    if (!entry) return null;
    this.tickets.delete(ticket);
    if (entry.expiresAt < Date.now()) return null;
    return { playerId: entry.playerId, name: entry.name };
  }

  private schedulePrune(): void {
    if (this.pruneTimer) return;
    this.pruneTimer = setTimeout(() => {
      this.pruneTimer = null;
      const now = Date.now();
      for (const [id, t] of this.tickets) {
        if (t.expiresAt < now) this.tickets.delete(id);
      }
      if (this.tickets.size > 0) this.schedulePrune();
    }, env.wsTicketSeconds * 1000);
  }
}

export const ticketStore = new TicketStore();
