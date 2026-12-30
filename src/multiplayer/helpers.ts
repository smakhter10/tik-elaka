/**
 * Pure multiplayer helpers: versions, lifecycle, revisions, command identity,
 * deadlines, channel topics and resync decisions. No DOM, network or database code.
 */
import { CONTENT_VERSION } from "../data/index";
import { V3_RULE_VERSION } from "../engine/v3Rules";
import {
  ACTIVE_ONLINE_MATCH_STATUSES,
  MATCH_STATUS_TRANSITIONS,
  TERMINAL_ONLINE_MATCH_STATUSES,
  type CommandId,
  type IsoTimestamp,
  type MatchId,
  type OnlineMatchStatus,
  type SyncCursorView,
  type ServerSyncWindow,
  type ResyncDecision,
  type VersionCompatibility,
} from "./protocol";

/** Online matches currently support exactly the frozen Combat V3.1 catalog. */
export const SUPPORTED_ONLINE_RULES_VERSION = V3_RULE_VERSION;
export const SUPPORTED_ONLINE_CONTENT_VERSION = CONTENT_VERSION;

/* ------------------------------------------------------------------ */
/* Version compatibility                                               */
/* ------------------------------------------------------------------ */

export function checkOnlineVersion(input: {
  rulesVersion: unknown;
  contentVersion: unknown;
}): VersionCompatibility {
  if (
    typeof input.rulesVersion !== "string" ||
    input.rulesVersion.length === 0 ||
    typeof input.contentVersion !== "string" ||
    input.contentVersion.length === 0
  ) {
    return { compatible: false, reason: "INVALID_VERSION" };
  }
  if (input.rulesVersion !== SUPPORTED_ONLINE_RULES_VERSION) {
    return { compatible: false, reason: "RULES_VERSION_MISMATCH" };
  }
  if (input.contentVersion !== SUPPORTED_ONLINE_CONTENT_VERSION) {
    return { compatible: false, reason: "CONTENT_VERSION_MISMATCH" };
  }
  return { compatible: true };
}

/* ------------------------------------------------------------------ */
/* Match lifecycle                                                     */
/* ------------------------------------------------------------------ */

export function isTerminalMatchStatus(status: OnlineMatchStatus): boolean {
  return (TERMINAL_ONLINE_MATCH_STATUSES as readonly string[]).includes(status);
}

export function isActiveMatchStatus(status: OnlineMatchStatus): boolean {
  return (ACTIVE_ONLINE_MATCH_STATUSES as readonly string[]).includes(status);
}

export function canTransitionMatchStatus(
  from: OnlineMatchStatus,
  to: OnlineMatchStatus,
): boolean {
  return (MATCH_STATUS_TRANSITIONS[from] ?? []).includes(to);
}

export function assertMatchTransition(from: OnlineMatchStatus, to: OnlineMatchStatus): void {
  if (!canTransitionMatchStatus(from, to)) {
    throw new Error(`Invalid online match transition: ${from} -> ${to}`);
  }
}

/* ------------------------------------------------------------------ */
/* State revision                                                      */
/* ------------------------------------------------------------------ */

export function isValidRevision(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** Server helper: computes the next committed revision (shared revisions only advance on resolution/phase commits). */
export function nextStateRevision(current: number): number {
  if (!isValidRevision(current)) {
    throw new RangeError("State revision must be a non-negative safe integer");
  }
  if (current >= Number.MAX_SAFE_INTEGER) throw new RangeError("State revision overflow");
  return current + 1;
}

export function isExpectedRevision(current: number, expected: number): boolean {
  return isValidRevision(current) && isValidRevision(expected) && current === expected;
}

/* ------------------------------------------------------------------ */
/* Command identity                                                    */
/* ------------------------------------------------------------------ */

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NIL_UUID = "00000000-0000-0000-0000-000000000000";

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value) && value.toLowerCase() !== NIL_UUID;
}

export function isValidCommandId(value: unknown): value is CommandId {
  return isUuid(value);
}

/**
 * Generates a command UUID once per lock attempt. Reuse the same value on retry so the
 * server can deduplicate an interrupted or repeated request.
 */
export function createCommandId(randomUUID?: () => string): CommandId {
  if (randomUUID) {
    const id = randomUUID();
    if (!isUuid(id)) throw new Error("randomUUID provider returned an invalid command id");
    return id;
  }
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === "function") {
    return cryptoApi.randomUUID();
  }
  if (cryptoApi && typeof cryptoApi.getRandomValues === "function") {
    const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  throw new Error("Secure randomness is unavailable; cannot create a command id");
}

/* ------------------------------------------------------------------ */
/* Deadlines                                                           */
/* ------------------------------------------------------------------ */

export function planningDeadlineFrom(nowMs: number, seconds: number): IsoTimestamp {
  if (!Number.isFinite(nowMs)) throw new RangeError("nowMs must be finite");
  if (!Number.isFinite(seconds) || seconds <= 0) throw new RangeError("seconds must be positive");
  return new Date(Math.trunc(nowMs) + Math.round(seconds * 1000)).toISOString();
}

export function parseDeadline(deadline: IsoTimestamp | null | undefined): number | null {
  if (typeof deadline !== "string" || deadline.length === 0) return null;
  const ms = Date.parse(deadline);
  return Number.isFinite(ms) ? ms : null;
}

/** Milliseconds left, clamped at zero. Returns null when there is no valid deadline. */
export function millisecondsUntilDeadline(
  deadline: IsoTimestamp | null | undefined,
  nowMs: number,
): number | null {
  const target = parseDeadline(deadline);
  if (target === null || !Number.isFinite(nowMs)) return null;
  return Math.max(0, target - nowMs);
}

export function isDeadlineExpired(
  deadline: IsoTimestamp | null | undefined,
  nowMs: number,
): boolean {
  const target = parseDeadline(deadline);
  if (target === null || !Number.isFinite(nowMs)) return false;
  return nowMs >= target;
}

/* ------------------------------------------------------------------ */
/* Realtime topic                                                      */
/* ------------------------------------------------------------------ */

export const MATCH_CHANNEL_PREFIX = "match:";

/** Private Supabase Realtime broadcast topic for a single match. */
export function matchChannelTopic(matchId: MatchId): string {
  if (!isUuid(matchId)) throw new Error("matchChannelTopic requires a UUID match id");
  return `${MATCH_CHANNEL_PREFIX}${matchId.toLowerCase()}`;
}

/* ------------------------------------------------------------------ */
/* Reconnection / resync decision                                      */
/* ------------------------------------------------------------------ */

/**
 * Chooses the cheapest safe recovery after a reconnect or missed broadcast.
 * FETCH_EVENTS returns the current authorized view plus visibility-filtered events after the cursor.
 */
export function decideResync(local: SyncCursorView, server: ServerSyncWindow): ResyncDecision {
  if (
    !isValidRevision(local.revision) ||
    !isValidRevision(local.lastEventSequence) ||
    !isValidRevision(server.revision) ||
    !isValidRevision(server.latestSequence) ||
    (server.earliestAvailableSequence !== null && !isValidRevision(server.earliestAvailableSequence))
  ) {
    return { mode: "FULL_SNAPSHOT", reason: "INVALID_CURSOR" };
  }
  if (local.revision > server.revision || local.lastEventSequence > server.latestSequence) {
    return { mode: "FULL_SNAPSHOT", reason: "CURSOR_AHEAD" };
  }
  if (local.revision === server.revision && local.lastEventSequence === server.latestSequence) {
    return { mode: "UP_TO_DATE" };
  }
  if (local.lastEventSequence < server.latestSequence) {
    if (server.earliestAvailableSequence === null) {
      return { mode: "FULL_SNAPSHOT", reason: "EVENTS_PRUNED" };
    }
    const nextNeeded = local.lastEventSequence + 1;
    if (nextNeeded < server.earliestAvailableSequence) {
      return { mode: "FULL_SNAPSHOT", reason: "EVENTS_PRUNED" };
    }
    return { mode: "FETCH_EVENTS", afterSequence: local.lastEventSequence };
  }
  // Same event cursor but a different revision: state changed without retained events.
  return { mode: "FULL_SNAPSHOT", reason: "REVISION_MISMATCH" };
}

/* ------------------------------------------------------------------ */
/* Private room codes (shared by server code in later phases)           */
/* ------------------------------------------------------------------ */

export type { PrivateRoomCode } from "./protocol";

/** Allowed alphabet for private room codes (no 0/O/1/I/L). Matches the SQL constraint. */
export const PRIVATE_ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
