/**
 * Pure server-side gate for locking a turn. No database or network code: trusted server code
 * loads the authoritative state and submission row, calls this, then persists the result.
 * It never resolves combat and never exposes opposing submissions.
 */
import { validateV3Deck } from "../data/combatV3";
import type { MatchState, PlannedPlay, Side } from "../engine/types";
import { validatePlan } from "../engine/validator";
import {
  SUPPORTED_ONLINE_CONTENT_VERSION,
  SUPPORTED_ONLINE_RULES_VERSION,
} from "./helpers";
import type {
  OnlineDeckSnapshot,
  OnlineErrorCode,
  OnlineMatchSummary,
  TurnSubmission,
} from "./protocol";

/** A hand can never exceed the 12-card deck; larger payloads are rejected outright. */
export const MAX_SUBMITTED_ACTIONS = 12;

/** Validates untrusted action JSON and strips everything except cardInstanceId and lane. */
export function normalizePlannedActions(input: unknown): PlannedPlay[] | null {
  if (!Array.isArray(input) || input.length > MAX_SUBMITTED_ACTIONS) return null;
  const actions: PlannedPlay[] = [];
  for (const item of input) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const record = item as Record<string, unknown>;
    const cardInstanceId = record.cardInstanceId;
    const lane = record.lane;
    if (
      typeof cardInstanceId !== "string" ||
      cardInstanceId.length === 0 ||
      cardInstanceId.length > 64
    ) {
      return null;
    }
    if (lane !== 0 && lane !== 1 && lane !== 2) return null;
    actions.push({ cardInstanceId, lane });
  }
  return actions;
}

export function samePlanActions(left: readonly PlannedPlay[], right: readonly PlannedPlay[]): boolean {
  if (left.length !== right.length) return false;
  return left.every(
    (play, index) =>
      play.cardInstanceId === right[index].cardInstanceId && play.lane === right[index].lane,
  );
}

export interface DeckSnapshotInput {
  deckId: string;
  name: string;
  faction: Side;
  cardIds: readonly string[];
}

/**
 * Server-side deck snapshot: validates the 12-card faction deck with the Combat V3.1 deck
 * validator and pins the rules/content versions for the lifetime of the match.
 */
export function createOnlineDeckSnapshot(input: DeckSnapshotInput): OnlineDeckSnapshot | null {
  if (!input || typeof input !== "object") return null;
  if (typeof input.deckId !== "string" || input.deckId.length === 0) return null;
  if (typeof input.name !== "string") return null;
  const name = input.name.trim();
  if (name.length === 0 || name.length > 48) return null;
  if (!Array.isArray(input.cardIds)) return null;
  if (input.cardIds.some((id) => typeof id !== "string")) return null;
  if (!validateV3Deck(input.cardIds, input.faction).ok) return null;
  return {
    deckId: input.deckId,
    name,
    faction: input.faction,
    cardIds: [...input.cardIds],
    rulesVersion: SUPPORTED_ONLINE_RULES_VERSION,
    contentVersion: SUPPORTED_ONLINE_CONTENT_VERSION,
  };
}

export interface TurnLockContext {
  /** Authenticated player id and seat side, derived on the server (never from request body). */
  playerId: string;
  side: Side;
  request: {
    matchId: string;
    turnNumber: number;
    expectedRevision: number;
    actions: unknown;
    commandId: string;
  };
  /** Current match metadata read from the matches row. */
  match: Pick<
    OnlineMatchSummary,
    "matchId" | "status" | "stateRevision" | "currentTurn" | "planningDeadline"
  >;
  /** Authoritative Combat V3.1 state, server-only. */
  authoritativeState: MatchState;
  /** This player's existing row for the active turn, or null. */
  existingOwn: TurnSubmission | null;
  /** True if this command id already belongs to another player's submission. */
  commandIdTakenByAnother: boolean;
  nowMs: number;
  /** Optional server-enforced deadline used when the match row has no planning deadline. */
  fallbackDeadlineMs?: number | null;
}

export type TurnLockDecision =
  | { outcome: "ACCEPT"; actions: PlannedPlay[]; commandId: string }
  | { outcome: "DUPLICATE"; submission: TurnSubmission }
  | { outcome: "REJECT"; error: OnlineErrorCode; message: string; validationErrors?: string[] };

function reject(
  error: OnlineErrorCode,
  message: string,
  validationErrors?: string[],
): TurnLockDecision {
  return validationErrors
    ? { outcome: "REJECT", error, message, validationErrors }
    : { outcome: "REJECT", error, message };
}

function deadlineExpired(deadline: string | null, nowMs: number, fallbackMs?: number | null): boolean {
  if (typeof deadline === "string" && deadline.length > 0) {
    const target = Date.parse(deadline);
    if (Number.isFinite(target)) return nowMs >= target;
  }
  return typeof fallbackMs === "number" && Number.isFinite(fallbackMs) ? nowMs >= fallbackMs : false;
}

/**
 * Order: shape -> idempotent duplicate/conflict -> lifecycle/revision/deadline -> engine legality.
 * A null/empty plan is a legal pass in Combat V3.1.
 */
export function evaluateTurnLock(ctx: TurnLockContext): TurnLockDecision {
  const { request, match, existingOwn } = ctx;
  if (!request || typeof request !== "object") {
    return reject("INVALID_REQUEST", "Invalid turn submission request");
  }
  if (typeof request.matchId !== "string" || request.matchId.length === 0) {
    return reject("INVALID_REQUEST", "matchId is required");
  }
  if (!Number.isInteger(request.turnNumber) || request.turnNumber < 1 || request.turnNumber > 6) {
    return reject("INVALID_REQUEST", "turnNumber must be between 1 and 6");
  }
  if (typeof request.expectedRevision !== "number" || !Number.isSafeInteger(request.expectedRevision) || request.expectedRevision < 0) {
    return reject("INVALID_REQUEST", "expectedRevision must be a non-negative integer");
  }
  if (typeof request.commandId !== "string" || request.commandId.length < 8 || request.commandId.length > 64) {
    return reject("INVALID_REQUEST", "commandId is required");
  }
  const actions = normalizePlannedActions(request.actions);
  if (!actions) {
    return reject("INVALID_REQUEST", "Actions must be an ordered array of { cardInstanceId, lane }");
  }

  if (existingOwn && existingOwn.commandId === request.commandId) {
    const sameTarget =
      existingOwn.matchId === request.matchId &&
      existingOwn.playerId === ctx.playerId &&
      existingOwn.turnNumber === request.turnNumber;
    if (sameTarget && samePlanActions(existingOwn.actions, actions)) {
      return { outcome: "DUPLICATE", submission: existingOwn };
    }
    return reject("COMMAND_ID_CONFLICT", "commandId was already used for a different submission");
  }
  if (existingOwn?.locked) {
    return reject("SUBMISSION_LOCKED", "A locked submission already exists for this turn");
  }
  if (ctx.commandIdTakenByAnother) {
    return reject("COMMAND_ID_CONFLICT", "commandId has already been used");
  }

  if (match.status !== "PLANNING") {
    return reject("MATCH_NOT_PLANNING", `Match is ${match.status}, not PLANNING`);
  }
  if (match.currentTurn !== request.turnNumber) {
    return reject("TURN_MISMATCH", `Turn ${request.turnNumber} is not the active turn`);
  }
  if (match.stateRevision !== request.expectedRevision) {
    return reject("REVISION_CONFLICT", "Match state has advanced; resync before submitting");
  }
  if (deadlineExpired(match.planningDeadline, ctx.nowMs, ctx.fallbackDeadlineMs)) {
    return reject("DEADLINE_EXPIRED", "Planning deadline has passed");
  }

  const validation = validatePlan(ctx.authoritativeState, ctx.side, actions);
  if (!validation.ok) {
    return reject("ILLEGAL_PLAN", "Turn plan is not legal", validation.errors);
  }
  return { outcome: "ACCEPT", actions, commandId: request.commandId };
}

/** True once both seats have locked submissions for the active turn. */
export function bothTurnSubmissionsLocked(
  submissions: readonly Pick<TurnSubmission, "turnNumber" | "locked">[],
  turnNumber: number,
): boolean {
  const active = submissions.filter((row) => row.turnNumber === turnNumber && row.locked);
  return active.length === 2;
}
