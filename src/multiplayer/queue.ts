import type { Side } from "../engine/types";

export type QueueAction =
  | { action: "status" | "renew" | "cancel" }
  | { action: "join"; side: Side; deckId: string; deckRevision: number | null };

export interface QueueEntry {
  side: Side;
  deckId: string;
  queuedAt: string;
  expiresAt: string;
  serverTime: string;
}

export interface QueueResult {
  ok: true;
  entry?: QueueEntry;
  matchId?: string;
}
