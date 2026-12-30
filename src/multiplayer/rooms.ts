import type { Side } from "../engine/types";
import type { PublicPlayerIdentity } from "./protocol";

export const ROOM_CODE = /^[A-HJ-NP-Z2-9]{6}$/;
export const ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const STARTER_DECK_IDS = {
  GUARDIAN: "00000000-0000-4000-8000-000000000001",
  SHADOW: "00000000-0000-4000-8000-000000000002",
} as const;

export interface RoomPlayer extends PublicPlayerIdentity {
  faction: Side;
  deckId: string | null;
  deckRevision: number | null;
  deckName: string | null;
  ready: boolean;
}

export interface PrivateRoom {
  id: string;
  topicId: string;
  revision: number;
  code: string;
  hostId: string;
  expiresAt: string;
  status: "WAITING" | "PREPARING" | "READY" | "IN_MATCH" | "EXPIRED" | "CLOSED";
  matchId: string | null;
  players: RoomPlayer[];
}

export type RoomAction =
  | { action: "resume" | "create" }
  | { action: "join"; code: string }
  | { action: "get" | "start" | "leave"; roomId: string }
  | { action: "faction"; roomId: string; side: Side }
  | { action: "deck"; roomId: string; side: Side; deckId: string; deckRevision: number | null }
  | { action: "ready"; roomId: string; ready: boolean };

export interface RoomResult {
  ok: true;
  room?: PrivateRoom;
  matchId?: string;
}

export function normalizeRoomCode(value: string): string {
  return value.trim().toUpperCase();
}

export function roomTopic(id: string): string {
  return `room:${id}`;
}
