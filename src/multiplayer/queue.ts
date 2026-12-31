import type { Side } from "../engine/types";

export interface QueueDeckChoice {
  deckId: string;
  deckRevision: number | null;
}

export type QueueAction =
  | { action: "status" | "renew" | "cancel" }
  | { action: "join"; decks?: Partial<Record<Side, QueueDeckChoice>> };

export interface QueueEntry {
  queuedAt: string;
  expiresAt: string;
  serverTime: string;
}

export interface QueueResult {
  ok: true;
  entry?: QueueEntry;
  matchId?: string;
}
