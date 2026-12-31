/**
 * Phase 9C authoritative match operations.
 *
 * All protected operations authenticate the caller through the injected store,
 * verify match membership and version compatibility, run Combat V3.1 through the
 * shared engine wrapper, persist via transactional/compare-and-swap store methods,
 * and return only player-specific projections or safe structured errors.
 */
import type { MatchState, PlannedPlay, Side } from "../../engine/types";
import { makeConcessionResult } from "../../engine/scoring";
import type { CombatFrame } from "../../store/combatPlayback";
import { fallbackSeat, lockFallbackPlan } from "./quickMatchOpponent";
import {
  SUPPORTED_ONLINE_CONTENT_VERSION,
  SUPPORTED_ONLINE_RULES_VERSION,
  checkOnlineVersion,
  createCommandId,
  isUuid,
  nextStateRevision,
  planningDeadlineFrom,
} from "../helpers";
import {
  bothTurnSubmissionsLocked,
  createOnlineDeckSnapshot,
  evaluateTurnLock,
} from "../submission";
import {
  buildPlayerVisibleMatchState,
  visibleEventsForSide,
} from "../projection";
import {
  MATCH_API_OPERATIONS,
  type AuthoritativeSeatAssignment,
  type CommandId,
  type ConcedeMatchResponse,
  type CreateMatchResponse,
  type EventVisibility,
  type MatchApiOperation,
  type MatchEventsResponse,
  type MatchSyncResponse,
  type OnlineDeckSnapshot,
  type OnlineErrorCode,
  type OnlineErrorResponse,
  type OnlineGameplayEvent,
  type OnlineMatchSummary,
  type OnlineOpponent,
  type OnlineSettings,
  type PlayerId,
  type PlayerVisibleMatchState,
  type PresentationAckResponse,
  type ResolveTurnResponse,
  type SubmitTurnResponse,
  type TurnResolution,
  type TurnSubmission,
} from "../protocol";
import {
  buildOnlineMatchResult,
  concedeAuthoritativeMatch,
  draftsToOnlineEvents,
  generateServerSeed,
  initializeAuthoritativeMatch,
  resolveAuthoritativeTurn,
  toStoredEventDrafts,
  type StoredEventDraft,
} from "./combat";
import {
  RESOLUTION_LEASE_SECONDS,
  type MatchStore,
  type ServerMatchSnapshot,
  type ServerSeat,
} from "./store";

export interface MatchApiRequestInput {
  operation: unknown;
  request: unknown;
  accessToken: string | null;
}

export interface MatchApiHandlerOptions {
  /** Trusted runtime configuration. Never sourced from the HTTP request body. */
  matchCreationKey?: string;
  now?: () => number;
  generateId?: () => string;
  generateSeed?: () => number;
  leaseSeconds?: number;
}

export interface MatchApiHandlerResult {
  httpStatus: number;
  body: unknown;
}

function statusForError(code: OnlineErrorCode): number {
  switch (code) {
    case "UNAUTHENTICATED":
      return 401;
    case "FORBIDDEN":
    case "NOT_A_PARTICIPANT":
      return 403;
    case "MATCH_NOT_FOUND":
      return 404;
    case "ONLINE_DISABLED":
    case "MAINTENANCE":
      return 503;
    case "RATE_LIMITED":
      return 429;
    case "SERVER_ERROR":
      return 500;
    case "INVALID_REQUEST":
      return 400;
    case "ILLEGAL_PLAN":
      return 422;
    default:
      return 409;
  }
}

function failure(
  error: OnlineErrorCode,
  message: string,
  extra?: { stateRevision?: number; validationErrors?: string[] },
): MatchApiHandlerResult {
  const body: OnlineErrorResponse = extra
    ? { ok: false, error, message, ...extra }
    : { ok: false, error, message };
  return { httpStatus: statusForError(error), body };
}

function ok(body: unknown): MatchApiHandlerResult {
  return { httpStatus: 200, body };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isTurnNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 6;
}

function stripDeckSnapshot(seat: ServerSeat) {
  const { deckSnapshot: _privateSnapshot, ...publicSeat } = seat;
  void _privateSnapshot;
  return publicSeat;
}

function currentPlanningSubmissions(
  snapshot: ServerMatchSnapshot,
): Partial<Record<Side, PlannedPlay[]>> | undefined {
  if (snapshot.match.status !== "PLANNING") return undefined;
  const plans: Partial<Record<Side, PlannedPlay[]>> = {};
  for (const row of snapshot.submissions) {
    if (!row.locked || row.turnNumber !== snapshot.match.currentTurn) continue;
    const seat = snapshot.seats.find((candidate) => candidate.playerId === row.playerId);
    if (seat) plans[seat.faction] = row.actions;
  }
  return plans;
}

function projectState(
  snapshot: ServerMatchSnapshot,
  viewerId: PlayerId,
  serverTimeIso: string,
): PlayerVisibleMatchState {
  const seats = snapshot.seats.map(stripDeckSnapshot);
  const projected = buildPlayerVisibleMatchState({
    match: snapshot.match,
    viewerId,
    seats,
    identities: snapshot.identities,
    state: snapshot.state,
    serverTime: serverTimeIso,
    latestEventSequence: snapshot.latestEventSequence,
    presentationRange:
      snapshot.match.status === "PRESENTATION" && snapshot.resolutionRange
        ? snapshot.resolutionRange
        : null,
    planningSubmissions: currentPlanningSubmissions(snapshot),
  });
  if (projected.opponent && fallbackSeat(snapshot)?.playerId === projected.opponent.userId) {
    delete projected.opponent.lastSeenAt;
  }
  return projected;
}

function versionCompatible(snapshot: ServerMatchSnapshot): boolean {
  return checkOnlineVersion({
    rulesVersion: snapshot.match.rulesVersion,
    contentVersion: snapshot.match.contentVersion,
  }).compatible;
}

async function safePublish(
  store: Pick<MatchStore, "publishSignal">,
  matchId: string,
  message: Parameters<MatchStore["publishSignal"]>[1],
): Promise<void> {
  try {
    await store.publishSignal(matchId, message);
  } catch {
    // Realtime broadcast is a best-effort hint; authoritative state lives in Postgres.
  }
}

function readSeatAssignment(value: unknown): AuthoritativeSeatAssignment | null {
  const record = asRecord(value);
  if (!record) return null;
  if (!isUuid(record.playerId) || !isUuid(record.deckId)) return null;
  return { playerId: record.playerId, deckId: record.deckId };
}

function mapStoreRejection(
  status: string,
  stateRevision: number | undefined,
): MatchApiHandlerResult {
  const known: OnlineErrorCode[] = [
    "MATCH_NOT_FOUND",
    "NOT_A_PARTICIPANT",
    "VERSION_MISMATCH",
    "MATCH_NOT_PLANNING",
    "MATCH_NOT_PRESENTING",
    "TURN_MISMATCH",
    "REVISION_CONFLICT",
    "DEADLINE_EXPIRED",
    "SUBMISSION_LOCKED",
    "COMMAND_ID_CONFLICT",
    "ILLEGAL_PLAN",
    "MATCH_ALREADY_FINISHED",
    "ONLINE_DISABLED",
    "INVALID_REQUEST",
    "SERVER_ERROR",
  ];
  const error = (known as string[]).includes(status) ? (status as OnlineErrorCode) : "SERVER_ERROR";
  const message =
    error === "SERVER_ERROR" ? "The match operation could not be completed" : `Operation rejected: ${error}`;
  return failure(error, message, stateRevision !== undefined ? { stateRevision } : undefined);
}

interface AttemptResolutionResult {
  resolved: boolean;
  status: string;
  stateRevision: number;
  turnNumber: number;
  newRevision?: number;
  newState?: MatchState;
  drafts?: StoredEventDraft[];
  fromSequence?: number;
  toSequence?: number;
  presentationDeadline?: string;
  resolvedAt?: string;
}

async function attemptResolution(
  store: MatchStore,
  matchId: string,
  turnNumber: number,
  expectedRevision: number,
  nowMs: number,
  nowIso: string,
  settings: OnlineSettings,
  options: {
    generateId: () => string;
    leaseSeconds: number;
  },
): Promise<AttemptResolutionResult> {
  const ownerToken = options.generateId();
  const claim = await store.claimResolution({
    matchId,
    expectedRevision,
    ownerToken,
    nowMs,
    leaseSeconds: options.leaseSeconds,
  });
  if (claim.status !== "CLAIMED") {
    return {
      resolved: false,
      status: claim.status,
      stateRevision: claim.status === "MATCH_NOT_FOUND" ? expectedRevision : claim.stateRevision,
      turnNumber,
    };
  }

  const snapshot = await store.loadMatch(matchId);
  if (!snapshot) {
    return { resolved: false, status: "MATCH_NOT_FOUND", stateRevision: expectedRevision, turnNumber };
  }
  const lockedRows = snapshot.submissions.filter(
    (row) => row.turnNumber === turnNumber && row.locked,
  );
  if (!bothTurnSubmissionsLocked(lockedRows, turnNumber)) {
    return { resolved: false, status: "NOT_READY", stateRevision: snapshot.match.stateRevision, turnNumber };
  }
  const guardianSeat = snapshot.seats.find((seat) => seat.faction === "GUARDIAN");
  const shadowSeat = snapshot.seats.find((seat) => seat.faction === "SHADOW");
  if (!guardianSeat || !shadowSeat) {
    return { resolved: false, status: "NOT_READY", stateRevision: snapshot.match.stateRevision, turnNumber };
  }
  const actionsFor = (seat: ServerSeat): PlannedPlay[] =>
    lockedRows.find((row) => row.playerId === seat.playerId)?.actions ?? [];
  const engineResult = resolveAuthoritativeTurn({
    state: snapshot.state,
    guardianActions: actionsFor(guardianSeat),
    shadowActions: actionsFor(shadowSeat),
    includePlayback: snapshot.match.timed || snapshot.match.planningDeadline === null,
  });
  const timedOut = snapshot.match.timed ? snapshot.seats.filter((seat) =>
    (seat.missedTurns ?? 0) >= (snapshot.inactivityLimit ?? 2)) : [];
  if (timedOut.length > 0) {
    engineResult.events = engineResult.events.filter((event) => event.type !== "MATCH_FINISHED");
    engineResult.state.phase = "FINISHED";
    engineResult.state.result = null;
    if (timedOut.length === 1) {
      const side = timedOut[0]!.faction;
      const { concededBy: _side, ...result } = makeConcessionResult(engineResult.state, side);
      void _side;
      engineResult.state.result = { ...result, reason: "TIMEOUT", timedOutSide: side };
      engineResult.events.push({
        type: "MATCH_FINISHED", id: engineResult.state.nextEventId++, turn: turnNumber, actor: side,
        message: "Match forfeited after consecutive missed turns", data: { reason: "TIMEOUT", winner: result.winner },
      });
    }
  }
  const drafts = toStoredEventDrafts(engineResult.events);
  const presentationSeconds = settings.presentationSeconds > 0 ? settings.presentationSeconds : 10;
  const duration = snapshot.match.timed
    ? timedPresentationSeconds(engineResult.events.filter((event) => event.type === "ONLINE_PLAYBACK")
        .map((event) => (event.data?.frames ?? []) as CombatFrame[]), presentationSeconds)
    : presentationSeconds;
  const presentationDeadline = planningDeadlineFrom(snapshot.match.timed ? Date.now() : nowMs, duration);
  const commit = await store.commitResolution({
    matchId,
    ownerToken,
    expectedRevision: snapshot.match.stateRevision,
    newState: engineResult.state,
    events: drafts,
    resolvedTurn: turnNumber,
    presentationDeadline,
    result: engineResult.state.result,
    nowIso,
  });
  if (commit.status !== "COMMITTED") {
    return {
      resolved: false,
      status: commit.status,
      stateRevision: commit.status === "LOST_CLAIM" ? commit.stateRevision : snapshot.match.stateRevision,
      turnNumber,
    };
  }
  const message: Parameters<MatchStore["publishSignal"]>[1] = {
    type: "TURN_RESOLVED",
    matchId,
    revision: commit.stateRevision,
    turnNumber,
    status: "PRESENTATION",
    eventFromSequence: commit.fromSequence ?? 0,
    eventToSequence: commit.toSequence ?? 0,
    presentationDeadline,
    serverTime: nowIso,
  };
  await safePublish(store, matchId, message);
  return {
    resolved: true,
    status: "PRESENTATION",
    stateRevision: commit.stateRevision,
    turnNumber,
    newRevision: commit.stateRevision,
    newState: engineResult.state,
    drafts,
    fromSequence: commit.fromSequence ?? undefined,
    toSequence: commit.toSequence ?? undefined,
    presentationDeadline,
    resolvedAt: nowIso,
  };
}

export function timedPresentationSeconds(
  seatFrames: readonly (readonly Pick<CombatFrame, "duration" | "cinematicDuration">[])[], minimum: number,
): number {
  const durations = seatFrames.map((frames) =>
    frames.reduce((total, frame) => total + (frame.cinematicDuration ?? frame.duration), 0));
  return Math.min(60, Math.max(minimum, Math.ceil(Math.max(0, ...durations) / 1000) + 1));
}

async function reconcileTimedMatch(store: MatchStore, matchId: string, actorId: string | null, settings: OnlineSettings) {
  const due = await store.reconcileDeadline?.(matchId, actorId);
  if (!due?.resolve || due.revision === undefined || due.turn === undefined) return !!due?.advanced;
  const now = Date.now();
  await attemptResolution(store, matchId, due.turn, due.revision, now, new Date(now).toISOString(), settings, {
    generateId: createCommandId, leaseSeconds: RESOLUTION_LEASE_SECONDS,
  });
  return true;
}

/** Treated like a service-only match operation by the Edge entry point. */
export async function sweepOnlineDeadlines(store: MatchStore) {
  const settings = await store.getSettings();
  if (!settings.onlineEnabled) return { checked: 0, failed: 0 };
  const matches = await store.dueTimedMatches?.() ?? [];
  let failed = 0;
  for (let offset = 0; offset < matches.length; offset += 5) {
    const batch = await Promise.allSettled(matches.slice(offset, offset + 5)
      .map((matchId) => reconcileTimedMatch(store, matchId, null, settings)));
    failed += batch.filter((attempt) => attempt.status === "rejected").length;
  }
  return { checked: matches.length, failed };
}

function resolutionPayload(
  matchId: string,
  attempt: AttemptResolutionResult,
  snapshot: ServerMatchSnapshot,
  side: Side,
  nowIso: string,
): TurnResolution | null {
  if (
    !attempt.resolved ||
    attempt.drafts === undefined ||
    attempt.newRevision === undefined ||
    attempt.fromSequence === undefined ||
    attempt.resolvedAt === undefined
  ) {
    return null;
  }
  const allEvents = draftsToOnlineEvents(matchId, attempt.drafts, {
    startSequence: attempt.fromSequence,
    stateRevision: attempt.newRevision,
    createdAt: attempt.resolvedAt,
  });
  const events = visibleEventsForSide(allEvents, side);
  const result =
    attempt.newState?.result != null
      ? buildOnlineMatchResult({
          matchId,
          state: attempt.newState,
          seats: snapshot.seats,
          completedAt: attempt.resolvedAt,
        })
      : null;
  return {
    matchId,
    turnNumber: attempt.turnNumber,
    revision: attempt.newRevision,
    status: "PRESENTATION",
    events,
    result,
    resolvedAt: attempt.resolvedAt,
  };
}

export type MatchCreationStore = Pick<MatchStore, "getProfile" | "getDeckForOwner" | "createMatch" | "loadMatch" | "publishSignal">;

/** Authorized server entry point. The HTTP caller must pass the appropriate creation guard first. */
export async function handleCreateMatch(
  store: MatchCreationStore,
  request: Record<string, unknown>,
  nowMs: number,
  nowIso: string,
  settings: OnlineSettings,
  options: { generateId: () => string; generateSeed: () => number },
): Promise<MatchApiHandlerResult> {
  if (settings.admissionsEnabled === false) return failure("MAINTENANCE", "New online battles are paused for maintenance.");
  let matchId: string;
  if (request.matchId !== undefined && request.matchId !== null) {
    if (!isUuid(request.matchId)) return failure("INVALID_REQUEST", "matchId must be a UUID");
    matchId = request.matchId;
  } else {
    matchId = options.generateId();
    if (!isUuid(matchId)) return failure("SERVER_ERROR", "Could not allocate a match id");
  }
  const guardian = readSeatAssignment(request.guardian);
  const shadow = readSeatAssignment(request.shadow);
  if (!guardian || !shadow) {
    return failure("INVALID_REQUEST", "guardian and shadow seats require valid playerId and deckId values");
  }
  if (guardian.playerId === shadow.playerId) {
    return failure("INVALID_REQUEST", "A match requires two distinct players");
  }
  const matchType = request.matchType ?? "PRIVATE";
  if (matchType !== "PRIVATE" && matchType !== "MATCHMAKING") {
    return failure("INVALID_REQUEST", "matchType must be PRIVATE or MATCHMAKING");
  }
  if (request.rulesVersion !== undefined || request.contentVersion !== undefined) {
    const compatible = checkOnlineVersion({
      rulesVersion: request.rulesVersion ?? SUPPORTED_ONLINE_RULES_VERSION,
      contentVersion: request.contentVersion ?? SUPPORTED_ONLINE_CONTENT_VERSION,
    });
    if (!compatible.compatible) {
      return failure("VERSION_MISMATCH", "Requested rules/content version is not supported online");
    }
  }
  const [guardianProfile, shadowProfile] = await Promise.all([
    store.getProfile(guardian.playerId),
    store.getProfile(shadow.playerId),
  ]);
  if (!guardianProfile || !shadowProfile) {
    return failure("INVALID_REQUEST", "Both seats require an existing player profile");
  }

  const [guardianDeck, shadowDeck] = await Promise.all([
    store.getDeckForOwner(guardian.deckId, guardian.playerId),
    store.getDeckForOwner(shadow.deckId, shadow.playerId),
  ]);
  if (!guardianDeck || !shadowDeck) {
    return failure("INVALID_REQUEST", "Each seat must reference a cloud deck owned by that player");
  }
  if (guardianDeck.faction !== "GUARDIAN" || shadowDeck.faction !== "SHADOW") {
    return failure("INVALID_REQUEST", "Deck faction must match the assigned seat");
  }
  const guardianSnapshot = createOnlineDeckSnapshot({
    deckId: guardianDeck.deckId,
    name: guardianDeck.name,
    faction: "GUARDIAN",
    cardIds: guardianDeck.cardIds,
  });
  const shadowSnapshot = createOnlineDeckSnapshot({
    deckId: shadowDeck.deckId,
    name: shadowDeck.name,
    faction: "SHADOW",
    cardIds: shadowDeck.cardIds,
  });
  if (!guardianSnapshot || !shadowSnapshot) {
    return failure("INVALID_REQUEST", "Deck failed Combat V3.1 validation");
  }

  const seed = options.generateSeed();
  const initialized = initializeAuthoritativeMatch({
    guardianDeck: guardianSnapshot.cardIds,
    shadowDeck: shadowSnapshot.cardIds,
    seed,
  });
  const events = toStoredEventDrafts(initialized.events);
  const planningDeadline = planningDeadlineFrom(nowMs, settings.planningSeconds);
  const created = await store.createMatch({
    matchId,
    rulesVersion: guardianSnapshot.rulesVersion,
    contentVersion: guardianSnapshot.contentVersion,
    matchType,
    seats: [
      { playerId: guardian.playerId, faction: "GUARDIAN", deckSnapshot: guardianSnapshot },
      { playerId: shadow.playerId, faction: "SHADOW", deckSnapshot: shadowSnapshot },
    ],
    state: initialized.state,
    events,
    planningDeadline,
    nowIso,
  });
  if (created.status === "EXISTS") {
    const existing = await store.loadMatch(matchId);
    if (!existing) return failure("SERVER_ERROR", "Existing match could not be loaded");
    const samePairing =
      existing.seats.some(
        (seat) =>
          seat.faction === "GUARDIAN" &&
          seat.playerId === guardian.playerId &&
          seat.deckSnapshot.deckId === guardian.deckId,
      ) &&
      existing.seats.some(
        (seat) =>
          seat.faction === "SHADOW" &&
          seat.playerId === shadow.playerId &&
          seat.deckSnapshot.deckId === shadow.deckId,
      );
    if (!samePairing || existing.match.matchType !== matchType) {
      return failure("COMMAND_ID_CONFLICT", "matchId is already used by another match");
    }
    return ok({
      ok: true,
      matchId,
      duplicate: true,
      state: projectState(existing, guardian.playerId, nowIso),
    } satisfies CreateMatchResponse);
  }

  const snapshot = await store.loadMatch(matchId);
  if (!snapshot) return failure("SERVER_ERROR", "Created match could not be loaded");
  const state = projectState(snapshot, guardian.playerId, nowIso);
  await safePublish(store, matchId, {
    type: "MATCH_STARTED",
    matchId,
    revision: snapshot.match.stateRevision,
    status: "PLANNING",
    turnNumber: snapshot.match.currentTurn,
    planningDeadline: snapshot.match.planningDeadline,
    serverTime: nowIso,
  });
  return ok({ ok: true, matchId, duplicate: false, state } satisfies CreateMatchResponse);
}

async function handleMatchSync(
  store: MatchStore,
  userId: PlayerId,
  request: Record<string, unknown>,
  nowIso: string,
  settings: OnlineSettings,
): Promise<MatchApiHandlerResult> {
  if (!isUuid(request.matchId)) return failure("INVALID_REQUEST", "matchId must be a UUID");
  const matchId = request.matchId;
  let afterSequence = 0;
  if (request.afterSequence !== undefined && request.afterSequence !== null) {
    if (!isNonNegativeInt(request.afterSequence)) {
      return failure("INVALID_REQUEST", "afterSequence must be a non-negative integer");
    }
    afterSequence = request.afterSequence;
  }
  if (request.knownRevision !== undefined && request.knownRevision !== null && !isNonNegativeInt(request.knownRevision)) {
    return failure("INVALID_REQUEST", "knownRevision must be a non-negative integer");
  }
  let snapshot = await store.loadMatch(matchId);
  if (!snapshot) return failure("MATCH_NOT_FOUND", "Match not found");
  const seat = snapshot.seats.find((candidate) => candidate.playerId === userId);
  if (!seat) return failure("NOT_A_PARTICIPANT", "You are not a participant in this match");
  if (!versionCompatible(snapshot)) {
    return failure("VERSION_MISMATCH", "Match rules/content version is not supported by this server");
  }
  if (snapshot.match.timed && ["PLANNING", "PRESENTATION", "RESOLVING"].includes(snapshot.match.status)) {
    if (await reconcileTimedMatch(store, matchId, userId, settings)) {
      snapshot = await store.loadMatch(matchId) ?? snapshot;
    }
    nowIso = new Date().toISOString();
  }
  const latestSequence = snapshot.latestEventSequence;
  let events: OnlineGameplayEvent[] = [];
  if (afterSequence < latestSequence) {
    const fetched = await store.fetchEvents({ matchId, actorId: userId, afterSequence, limit: 500 });
    if (fetched.status !== "OK") return failure("NOT_A_PARTICIPANT", "You are not a participant in this match");
    events = visibleEventsForSide(fetched.events, seat.faction).filter((event) => event.sequence <= latestSequence);
  }
  const earliestAvailableSequence = snapshot.earliestEventSequence;
  const state = projectState(snapshot, userId, nowIso);
  const response: MatchSyncResponse = {
    ok: true,
    state,
    events,
    latestSequence,
    earliestAvailableSequence,
    sync: {
      revision: snapshot.match.stateRevision,
      latestSequence,
      earliestAvailableSequence,
    },
    fullSnapshot: afterSequence === 0,
    syncedAt: nowIso,
  };
  return ok(response);
}

async function handleMatchEvents(
  store: MatchStore,
  userId: PlayerId,
  request: Record<string, unknown>,
): Promise<MatchApiHandlerResult> {
  if (!isUuid(request.matchId)) return failure("INVALID_REQUEST", "matchId must be a UUID");
  const matchId = request.matchId;
  let afterSequence = 0;
  if (request.afterSequence !== undefined && request.afterSequence !== null) {
    if (!isNonNegativeInt(request.afterSequence)) {
      return failure("INVALID_REQUEST", "afterSequence must be a non-negative integer");
    }
    afterSequence = request.afterSequence;
  }
  let limit = 200;
  if (request.limit !== undefined && request.limit !== null) {
    if (typeof request.limit !== "number" || !Number.isInteger(request.limit) || request.limit < 1) {
      return failure("INVALID_REQUEST", "limit must be a positive integer");
    }
    limit = Math.min(500, request.limit);
  }
  const snapshot = await store.loadMatch(matchId);
  if (!snapshot) return failure("MATCH_NOT_FOUND", "Match not found");
  const seat = snapshot.seats.find((candidate) => candidate.playerId === userId);
  if (!seat) return failure("NOT_A_PARTICIPANT", "You are not a participant in this match");
  if (!versionCompatible(snapshot)) {
    return failure("VERSION_MISMATCH", "Match rules/content version is not supported by this server");
  }
  const fetched = await store.fetchEvents({ matchId, actorId: userId, afterSequence, limit });
  if (fetched.status !== "OK") return failure("NOT_A_PARTICIPANT", "You are not a participant in this match");
  const hasNewer = fetched.events.some((event) => event.sequence > snapshot.latestEventSequence);
  const events = visibleEventsForSide(fetched.events, seat.faction).filter(
    (event) => event.sequence <= snapshot.latestEventSequence,
  );
  const response: MatchEventsResponse = {
    ok: true,
    events,
    latestSequence: snapshot.latestEventSequence,
    earliestAvailableSequence: snapshot.earliestEventSequence,
    hasMore: fetched.hasMore || hasNewer,
  };
  return ok(response);
}

async function handleSubmitTurn(
  store: MatchStore,
  userId: PlayerId,
  request: Record<string, unknown>,
  nowMs: number,
  nowIso: string,
  settings: OnlineSettings,
  options: { generateId: () => string; leaseSeconds: number },
): Promise<MatchApiHandlerResult> {
  if (!isUuid(request.matchId)) return failure("INVALID_REQUEST", "matchId must be a UUID");
  if (!isUuid(request.commandId)) return failure("INVALID_REQUEST", "commandId must be a UUID");
  const matchId = request.matchId;
  const snapshot = await store.loadMatch(matchId);
  if (!snapshot) return failure("MATCH_NOT_FOUND", "Match not found");
  const seat = snapshot.seats.find((candidate) => candidate.playerId === userId);
  if (!seat) return failure("NOT_A_PARTICIPANT", "You are not a participant in this match");
  if (!versionCompatible(snapshot)) {
    return failure("VERSION_MISMATCH", "Match rules/content version is not supported by this server");
  }
  const existingOwn =
    typeof request.turnNumber === "number"
      ? snapshot.submissions.find(
          (row) => row.playerId === userId && row.turnNumber === request.turnNumber,
        ) ?? null
      : null;
  const commandIdTakenByAnother =
    typeof request.commandId === "string" &&
    snapshot.submissions.some(
      (row) => row.commandId === request.commandId && row.playerId !== userId,
    );
  const decision = evaluateTurnLock({
    playerId: userId,
    side: seat.faction,
    request: {
      matchId,
      turnNumber: request.turnNumber as number,
      expectedRevision: request.expectedRevision as number,
      actions: request.actions,
      commandId: request.commandId as string,
    },
    match: {
      matchId: snapshot.match.matchId,
      status: snapshot.match.status,
      stateRevision: snapshot.match.stateRevision,
      currentTurn: snapshot.match.currentTurn,
      planningDeadline: snapshot.match.planningDeadline,
    },
    authoritativeState: snapshot.state,
    existingOwn,
    commandIdTakenByAnother,
    nowMs,
  });

  if (decision.outcome === "REJECT") {
    return failure(decision.error, decision.message, {
      stateRevision: snapshot.match.stateRevision,
      ...(decision.validationErrors ? { validationErrors: decision.validationErrors } : {}),
    });
  }
  if (decision.outcome === "DUPLICATE") {
    let stateRevision = snapshot.match.stateRevision;
    let resolved =
      snapshot.match.status === "PRESENTATION" ||
      snapshot.match.status === "COMPLETED" ||
      snapshot.match.currentTurn > decision.submission.turnNumber;
    // Recover an interrupted resolution: a retried lock that finds both plans already
    // locked may finish the compare-and-swap resolution without double-resolving.
    if (
      !resolved &&
      snapshot.match.status === "PLANNING" &&
      snapshot.match.currentTurn === decision.submission.turnNumber &&
      (bothTurnSubmissionsLocked(snapshot.submissions, decision.submission.turnNumber)
        || await lockFallbackPlan(store, snapshot, nowIso))
    ) {
      const attempt = await attemptResolution(
        store,
        matchId,
        decision.submission.turnNumber,
        snapshot.match.stateRevision,
        nowMs,
        nowIso,
        settings,
        options,
      );
      if (attempt.resolved) {
        resolved = true;
        stateRevision = attempt.stateRevision;
      } else if (attempt.status === "ALREADY_RESOLVED") {
        const current = await store.loadMatch(matchId);
        if (current) {
          resolved = current.match.stateRevision > snapshot.match.stateRevision;
          stateRevision = current.match.stateRevision;
        }
      }
    }
    const response: SubmitTurnResponse = {
      ok: true,
      status: "LOCKED",
      duplicate: true,
      resolved,
      stateRevision,
      turnNumber: decision.submission.turnNumber,
      submission: decision.submission,
    };
    return ok(response);
  }

  const locked = await store.lockSubmission({
    matchId,
    playerId: userId,
    turnNumber: request.turnNumber as number,
    expectedRevision: request.expectedRevision as number,
    actions: decision.actions,
    commandId: decision.commandId,
    nowIso,
  });
  if (locked.status === "REJECT") {
    return mapStoreRejection(locked.error, locked.stateRevision);
  }
  const submission = locked.submission;
  let resolved = false;
  let stateRevision = locked.stateRevision;
  if (locked.bothLocked || await lockFallbackPlan(store, snapshot, nowIso)) {
    const attempt = await attemptResolution(
      store,
      matchId,
      submission.turnNumber,
      locked.stateRevision,
      nowMs,
      nowIso,
      settings,
      options,
    );
    resolved = attempt.resolved;
    if (attempt.resolved) stateRevision = attempt.stateRevision;
  }
  // A committed turn already publishes TURN_RESOLVED. With both plans locked,
  // go straight to combat instead of waiting for an intermediate broadcast.
  if (!resolved && locked.status === "LOCKED") {
    await safePublish(store, matchId, {
      type: "TURN_LOCKED",
      matchId,
      revision: locked.stateRevision,
      turnNumber: submission.turnNumber,
      side: seat.faction,
      lockedAt: submission.lockedAt ?? nowIso,
      planningDeadline: snapshot.match.planningDeadline,
      serverTime: nowIso,
    });
  }
  const response: SubmitTurnResponse = {
    ok: true,
    status: "LOCKED",
    duplicate: locked.status === "DUPLICATE",
    resolved,
    stateRevision,
    turnNumber: submission.turnNumber,
    submission,
  };
  return ok(response);
}

async function handleResolveTurn(
  store: MatchStore,
  userId: PlayerId,
  request: Record<string, unknown>,
  nowMs: number,
  nowIso: string,
  settings: OnlineSettings,
  options: { generateId: () => string; leaseSeconds: number },
): Promise<MatchApiHandlerResult> {
  if (!isUuid(request.matchId)) return failure("INVALID_REQUEST", "matchId must be a UUID");
  const matchId = request.matchId;
  if (!isTurnNumber(request.turnNumber)) {
    return failure("INVALID_REQUEST", "turnNumber must be between 1 and 6");
  }
  const turnNumber = request.turnNumber;
  if (request.expectedRevision !== undefined && !isNonNegativeInt(request.expectedRevision)) {
    return failure("INVALID_REQUEST", "expectedRevision must be a non-negative integer");
  }
  const expectedGuard = request.expectedRevision as number | undefined;

  const snapshot = await store.loadMatch(matchId);
  if (!snapshot) return failure("MATCH_NOT_FOUND", "Match not found");
  const seat = snapshot.seats.find((candidate) => candidate.playerId === userId);
  if (!seat) return failure("NOT_A_PARTICIPANT", "You are not a participant in this match");
  if (!versionCompatible(snapshot)) {
    return failure("VERSION_MISMATCH", "Match rules/content version is not supported by this server");
  }
  if (expectedGuard !== undefined && expectedGuard !== snapshot.match.stateRevision) {
    const alreadyResolvedAhead =
      snapshot.match.stateRevision > expectedGuard &&
      snapshot.match.currentTurn === turnNumber &&
      (snapshot.match.status === "PRESENTATION" || snapshot.match.status === "COMPLETED");
    if (!alreadyResolvedAhead) {
      return failure("REVISION_CONFLICT", "Match state has advanced; resync before resolving", {
        stateRevision: snapshot.match.stateRevision,
      });
    }
  }

  const idempotentResponse = (current: ServerMatchSnapshot): MatchApiHandlerResult => {
    const response: ResolveTurnResponse = {
      ok: true,
      resolved: false,
      status: current.match.status,
      stateRevision: current.match.stateRevision,
      turnNumber,
      resolution: null,
      state: projectState(current, userId, nowIso),
    };
    return ok(response);
  };

  if (snapshot.match.status === "PRESENTATION" || snapshot.match.status === "COMPLETED") {
    if (snapshot.match.currentTurn !== turnNumber) {
      return failure("TURN_MISMATCH", `Turn ${turnNumber} is not the active turn`);
    }
    return idempotentResponse(snapshot);
  }
  if (snapshot.match.status === "ABANDONED") {
    return failure("MATCH_ALREADY_FINISHED", "Match is abandoned");
  }
  if (snapshot.match.currentTurn !== turnNumber) {
    return failure("TURN_MISMATCH", `Turn ${turnNumber} is not the active turn`, {
      stateRevision: snapshot.match.stateRevision,
    });
  }

  const attempt = await attemptResolution(
    store,
    matchId,
    turnNumber,
    snapshot.match.stateRevision,
    nowMs,
    nowIso,
    settings,
    options,
  );
  if (!attempt.resolved) {
    const current = (await store.loadMatch(matchId)) ?? snapshot;
    return idempotentResponse(current);
  }
  const updated = await store.loadMatch(matchId);
  if (!updated) return failure("SERVER_ERROR", "Resolved match could not be loaded");
  const response: ResolveTurnResponse = {
    ok: true,
    resolved: true,
    status: updated.match.status,
    stateRevision: updated.match.stateRevision,
    turnNumber,
    resolution: resolutionPayload(matchId, attempt, updated, seat.faction, nowIso),
    state: projectState(updated, userId, nowIso),
  };
  return ok(response);
}

async function handlePresentationAck(
  store: MatchStore,
  userId: PlayerId,
  request: Record<string, unknown>,
  nowMs: number,
  nowIso: string,
  settings: OnlineSettings,
): Promise<MatchApiHandlerResult> {
  if (!isUuid(request.matchId)) return failure("INVALID_REQUEST", "matchId must be a UUID");
  const matchId = request.matchId;
  if (!isNonNegativeInt(request.revision)) {
    return failure("INVALID_REQUEST", "revision must be a non-negative integer");
  }
  if (!isUuid(request.commandId)) {
    return failure("INVALID_REQUEST", "commandId must be a UUID");
  }
  const revision = request.revision;
  const commandId = request.commandId;
  const snapshot = await store.loadMatch(matchId);
  if (!snapshot) return failure("MATCH_NOT_FOUND", "Match not found");
  if (!snapshot.seats.some((seat) => seat.playerId === userId)) {
    return failure("NOT_A_PARTICIPANT", "You are not a participant in this match");
  }
  if (!versionCompatible(snapshot)) {
    return failure("VERSION_MISMATCH", "Match rules/content version is not supported by this server");
  }
  const planningDeadline = planningDeadlineFrom(nowMs, settings.planningSeconds);
  const opponent = fallbackSeat(snapshot);
  if (opponent && snapshot.match.status === "PRESENTATION" && revision === snapshot.match.stateRevision
      && opponent.acknowledgedRevision < revision) {
    await store.ackPresentation({ matchId, playerId: opponent.playerId, revision,
      commandId: createCommandId(), planningDeadline, nowIso });
  }
  const acked = await store.ackPresentation({
    matchId,
    playerId: userId,
    revision,
    commandId,
    planningDeadline,
    nowIso,
  });
  if (acked.status === "REJECT") {
    return mapStoreRejection(acked.error, acked.stateRevision);
  }
  if (acked.status === "WAITING") {
    const response: PresentationAckResponse = {
      ok: true,
      duplicate: acked.duplicate,
      acknowledged: true,
      stateRevision: acked.stateRevision,
      status: "PRESENTATION",
      planningDeadline: null,
    };
    return ok(response);
  }
  if (acked.status === "PLANNING") {
    if (!acked.duplicate) {
      await safePublish(store, matchId, {
        type: "PRESENTATION_READY",
        matchId,
        revision: acked.stateRevision,
        status: "PLANNING",
        turnNumber: acked.currentTurn,
        planningDeadline: acked.planningDeadline,
        serverTime: nowIso,
      });
    }
    const response: PresentationAckResponse = {
      ok: true,
      duplicate: acked.duplicate,
      acknowledged: true,
      stateRevision: acked.stateRevision,
      status: "PLANNING",
      planningDeadline: acked.planningDeadline,
    };
    return ok(response);
  }
  if (!acked.duplicate) {
    await safePublish(store, matchId, {
      type: "MATCH_COMPLETED",
      matchId,
      revision: acked.stateRevision,
      turnNumber: acked.currentTurn,
      winnerSide: acked.winnerSide,
      winnerPlayerId: acked.winnerPlayerId,
      resultReason: acked.resultReason,
      completedAt: acked.completedAt,
    });
  }
  const response: PresentationAckResponse = {
    ok: true,
    duplicate: acked.duplicate,
    acknowledged: true,
    stateRevision: acked.stateRevision,
    status: "COMPLETED",
    planningDeadline: null,
  };
  return ok(response);
}

async function handleConcede(
  store: MatchStore,
  userId: PlayerId,
  request: Record<string, unknown>,
  nowIso: string,
): Promise<MatchApiHandlerResult> {
  if (!isUuid(request.matchId)) return failure("INVALID_REQUEST", "matchId must be a UUID");
  const matchId = request.matchId;
  if (!isUuid(request.commandId)) {
    return failure("INVALID_REQUEST", "commandId must be a UUID");
  }
  const commandId = request.commandId;
  if (request.expectedRevision !== undefined && !isNonNegativeInt(request.expectedRevision)) {
    return failure("INVALID_REQUEST", "expectedRevision must be a non-negative integer");
  }
  const expectedRevision = request.expectedRevision as number | undefined;
  const snapshot = await store.loadMatch(matchId);
  if (!snapshot) return failure("MATCH_NOT_FOUND", "Match not found");
  const seat = snapshot.seats.find((candidate) => candidate.playerId === userId);
  if (!seat) return failure("NOT_A_PARTICIPANT", "You are not a participant in this match");
  if (!versionCompatible(snapshot)) {
    return failure("VERSION_MISMATCH", "Match rules/content version is not supported by this server");
  }

  if (snapshot.match.status === "COMPLETED" || snapshot.match.status === "ABANDONED") {
    const duplicate =
      snapshot.match.status === "COMPLETED" &&
      snapshot.concessionCommandId === commandId &&
      snapshot.state.result?.reason === "CONCESSION" &&
      snapshot.state.result.concededBy === seat.faction;
    if (duplicate) {
      const result = buildOnlineMatchResult({
        matchId,
        state: snapshot.state,
        seats: snapshot.seats,
        completedAt: snapshot.match.completedAt ?? nowIso,
      });
      if (!result) return failure("SERVER_ERROR", "Completed match result is missing");
      const response: ConcedeMatchResponse = {
        ok: true,
        duplicate: true,
        stateRevision: snapshot.match.stateRevision,
        result,
        events: [],
        state: projectState(snapshot, userId, nowIso),
      };
      return ok(response);
    }
    return failure("MATCH_ALREADY_FINISHED", "Match is already finished", {
      stateRevision: snapshot.match.stateRevision,
    });
  }
  if (snapshot.state.phase === "FINISHED") {
    return failure("MATCH_ALREADY_FINISHED", "The match result is already determined", {
      stateRevision: snapshot.match.stateRevision,
    });
  }
  if (snapshot.match.status === "RESOLVING") {
    return failure("REVISION_CONFLICT", "Turn resolution is in progress; resync and retry", {
      stateRevision: snapshot.match.stateRevision,
    });
  }
  if (expectedRevision !== undefined && expectedRevision !== snapshot.match.stateRevision) {
    return failure("REVISION_CONFLICT", "Match state has advanced; resync before conceding", {
      stateRevision: snapshot.match.stateRevision,
    });
  }
  if (snapshot.match.status !== "PLANNING" && snapshot.match.status !== "PRESENTATION") {
    return failure("MATCH_NOT_PLANNING", `Match is ${snapshot.match.status}`);
  }

  const conceded = concedeAuthoritativeMatch(snapshot.state, seat.faction);
  const resultPayload = conceded.state.result;
  if (!resultPayload) return failure("SERVER_ERROR", "Engine did not produce a concession result");
  const drafts = toStoredEventDrafts(conceded.events);
  const committed = await store.completeConcession({
    matchId,
    playerId: userId,
    expectedRevision: snapshot.match.stateRevision,
    commandId,
    newState: conceded.state,
    events: drafts,
    result: resultPayload,
    nowIso,
  });
  if (committed.status === "REJECT") {
    return mapStoreRejection(committed.error, committed.stateRevision);
  }
  if (committed.status === "DUPLICATE") {
    const current = await store.loadMatch(matchId);
    if (!current) return failure("SERVER_ERROR", "Completed match could not be loaded");
    const result = buildOnlineMatchResult({
      matchId,
      state: current.state,
      seats: current.seats,
      completedAt: current.match.completedAt ?? nowIso,
    });
    if (!result) return failure("SERVER_ERROR", "Completed match result is missing");
    const response: ConcedeMatchResponse = {
      ok: true,
      duplicate: true,
      stateRevision: current.match.stateRevision,
      result,
      events: [],
      state: projectState(current, userId, nowIso),
    };
    return ok(response);
  }
  if (committed.status === "MATCH_NOT_FOUND") {
    return failure("MATCH_NOT_FOUND", "Match not found");
  }

  const updated = await store.loadMatch(matchId);
  if (!updated) return failure("SERVER_ERROR", "Completed match could not be loaded");
  const result = buildOnlineMatchResult({
    matchId,
    state: updated.state,
    seats: updated.seats,
    completedAt: updated.match.completedAt ?? nowIso,
  });
  if (!result) return failure("SERVER_ERROR", "Completed match result is missing");
  const startSequence = committed.fromSequence ?? snapshot.latestEventSequence + 1;
  const events = visibleEventsForSide(
    draftsToOnlineEvents(matchId, drafts, {
      startSequence,
      stateRevision: committed.stateRevision,
      createdAt: nowIso,
    }),
    seat.faction,
  );
  await safePublish(store, matchId, {
    type: "MATCH_COMPLETED",
    matchId,
    revision: committed.stateRevision,
    turnNumber: updated.match.currentTurn,
    winnerSide: result.winnerSide,
    winnerPlayerId: result.winnerPlayerId,
    resultReason: result.reason,
    completedAt: result.completedAt,
  });
  const response: ConcedeMatchResponse = {
    ok: true,
    duplicate: false,
    stateRevision: committed.stateRevision,
    result,
    events,
    state: projectState(updated, userId, nowIso),
  };
  return ok(response);
}

export async function handleMatchApiRequest(
  store: MatchStore,
  input: MatchApiRequestInput,
  options: MatchApiHandlerOptions = {},
): Promise<MatchApiHandlerResult> {
  try {
    const now = options.now ?? (() => Date.now());
    const generateId = options.generateId ?? (() => createCommandId());
    const generateSeed = options.generateSeed ?? (() => generateServerSeed());
    const leaseSeconds = options.leaseSeconds ?? RESOLUTION_LEASE_SECONDS;
    const nowMs = now();
    const nowIso = new Date(nowMs).toISOString();

    if (
      typeof input.operation !== "string" ||
      !(MATCH_API_OPERATIONS as readonly string[]).includes(input.operation)
    ) {
      return failure("INVALID_REQUEST", "Unknown match operation");
    }
    const operation = input.operation as MatchApiOperation;
    if (typeof input.accessToken !== "string" || input.accessToken.length === 0) {
      return failure("UNAUTHENTICATED", "Authentication is required");
    }
    const isCreation = operation === "create-match";
    if (isCreation && (!options.matchCreationKey || input.accessToken !== options.matchCreationKey)) {
      return failure("FORBIDDEN", "Match creation requires an authorized server");
    }
    if (!isCreation && input.accessToken === options.matchCreationKey) {
      return failure("FORBIDDEN", "Match participation requires a player session");
    }
    const userId = isCreation ? null : await store.authenticate(input.accessToken);
    if (!isCreation && !userId) return failure("UNAUTHENTICATED", "Invalid or expired session");
    const request = asRecord(input.request);
    if (!request) return failure("INVALID_REQUEST", "Request body must be a JSON object");

    const settings = await store.getSettings();
    if (!settings.onlineEnabled) {
      return failure("ONLINE_DISABLED", "Online play is currently disabled");
    }

    if (isCreation) {
      return await handleCreateMatch(store, request, nowMs, nowIso, settings, { generateId, generateSeed });
    }
    if (!userId) return failure("UNAUTHENTICATED", "Invalid or expired session");
    switch (operation) {
      case "match-sync":
        return await handleMatchSync(store, userId, request, nowIso, settings);
      case "match-events":
        return await handleMatchEvents(store, userId, request);
      case "submit-turn":
        return await handleSubmitTurn(store, userId, request, nowMs, nowIso, settings, {
          generateId,
          leaseSeconds,
        });
      case "resolve-turn":
        return await handleResolveTurn(store, userId, request, nowMs, nowIso, settings, {
          generateId,
          leaseSeconds,
        });
      case "presentation-ack":
        return await handlePresentationAck(store, userId, request, nowMs, nowIso, settings);
      case "concede":
        return await handleConcede(store, userId, request, nowIso);
      default:
        return failure("INVALID_REQUEST", "Unknown match operation");
    }
  } catch {
    return failure("SERVER_ERROR", "The match operation failed safely");
  }
}
