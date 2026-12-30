/**
 * Tin Elaka — Multiplayer protocol contracts (Phase 9A).
 *
 * Pure TypeScript types shared by the React client and trusted server code.
 * The authoritative rules remain in src/engine (Combat V3.1); these contracts
 * only describe online lifecycle, visibility projections and transport.
 */
import type {
  GameEvent,
  MatchState,
  PlannedPlay,
  PlayerView,
  Result,
  Side,
} from "../engine/types";

export type MatchId = string;
export type PlayerId = string;
export type CommandId = string;
export type IsoTimestamp = string;

/* ------------------------------------------------------------------ */
/* Lifecycle                                                           */
/* ------------------------------------------------------------------ */

export const ONLINE_MATCH_STATUSES = [
  "WAITING_FOR_PLAYERS",
  "PLANNING",
  "RESOLVING",
  "PRESENTATION",
  "COMPLETED",
  "ABANDONED",
] as const;
export type OnlineMatchStatus = (typeof ONLINE_MATCH_STATUSES)[number];

export const TERMINAL_ONLINE_MATCH_STATUSES = ["COMPLETED", "ABANDONED"] as const;
export const ACTIVE_ONLINE_MATCH_STATUSES = [
  "WAITING_FOR_PLAYERS",
  "PLANNING",
  "RESOLVING",
  "PRESENTATION",
] as const;

/** Allowed forward transitions. Every finished match passes through PRESENTATION. */
export const MATCH_STATUS_TRANSITIONS: Readonly<Record<OnlineMatchStatus, readonly OnlineMatchStatus[]>> = {
  WAITING_FOR_PLAYERS: ["PLANNING", "ABANDONED"],
  PLANNING: ["RESOLVING", "ABANDONED"],
  RESOLVING: ["PRESENTATION", "ABANDONED"],
  PRESENTATION: ["PLANNING", "COMPLETED", "ABANDONED"],
  COMPLETED: [],
  ABANDONED: [],
};

export type MatchType = "PRIVATE" | "MATCHMAKING";
export type ParticipationStatus = "ACTIVE" | "LEFT" | "COMPLETED" | "ABANDONED";
export type EventVisibility = "PUBLIC" | Side;
export type WinnerSide = Side | "DRAW";
export type ResultReason = "LANES" | "CONCESSION" | "TIMEOUT" | "ABANDONMENT";

/* ------------------------------------------------------------------ */
/* Player identity                                                     */
/* ------------------------------------------------------------------ */

/** Public profile projection. Never contains an email or Auth secret. */
export interface PublicPlayerIdentity {
  userId: PlayerId;
  username: string;
  displayName: string;
  avatarAssetId: string | null;
}

export interface PlayerIdentity extends PublicPlayerIdentity {
  preferredFaction: Side;
}

export type OpponentIdentity = PublicPlayerIdentity;

/* ------------------------------------------------------------------ */
/* Decks                                                               */
/* ------------------------------------------------------------------ */

/** Server-validated deck snapshot stored on the seat. Card identifiers only. */
export interface OnlineDeckSnapshot {
  deckId: string;
  name: string;
  faction: Side;
  cardIds: string[];
  rulesVersion: string;
  contentVersion: string;
}

/* ------------------------------------------------------------------ */
/* Match records and player-visible state                              */
/* ------------------------------------------------------------------ */

export interface OnlineMatchSummary {
  matchId: MatchId;
  matchType: MatchType;
  rulesVersion: string;
  contentVersion: string;
  status: OnlineMatchStatus;
  currentTurn: number;
  timed?: boolean;
  stateRevision: number;
  planningDeadline: IsoTimestamp | null;
  presentationDeadline: IsoTimestamp | null;
  winnerSide: WinnerSide | null;
  winnerPlayerId: PlayerId | null;
  resultReason: ResultReason | null;
  createdAt: IsoTimestamp;
  startedAt: IsoTimestamp | null;
  completedAt: IsoTimestamp | null;
  lastActivityAt: IsoTimestamp;
}

/** Seat metadata. Deliberately excludes the private deck snapshot. */
export interface OnlineMatchPlayer {
  matchId: MatchId;
  playerId: PlayerId;
  faction: Side;
  participationStatus: ParticipationStatus;
  acknowledgedRevision: number;
  joinedAt: IsoTimestamp;
  lastSeenAt: IsoTimestamp;
  missedTurns?: number;
}

export interface OnlineOpponent extends PublicPlayerIdentity {
  faction: Side;
  participationStatus: ParticipationStatus;
  lastSeenAt?: IsoTimestamp;
}

export interface PlanningWindow {
  turnNumber: number;
  /** Server-controlled deadline (ISO UTC). Null when planning is not open. */
  deadline: IsoTimestamp | null;
  /** True once the viewer's locked submission has been accepted. */
  submitted: boolean;
  /** True once the opponent's locked submission has been accepted. */
  opponentSubmitted: boolean;
}

export interface PresentationWindow {
  revision: number;
  turnNumber: number;
  fromSequence: number;
  toSequence: number;
  acknowledged: boolean;
  deadline: IsoTimestamp | null;
}

/**
 * Everything a single authenticated player may receive for a match.
 * `view` comes from the engine's `getPlayerView`, which omits opponent hands,
 * opponent queues, deck orders, seed, RNG state and concealed locations.
 */
export interface PlayerVisibleMatchState {
  match: OnlineMatchSummary;
  viewer: OnlineMatchPlayer;
  opponent: OnlineOpponent | null;
  view: PlayerView;
  planning: PlanningWindow;
  presentation: PresentationWindow | null;
  latestEventSequence: number;
  /** Server clock at projection time, used to align countdowns without polling. */
  serverTime: IsoTimestamp;
}

/**
 * Server-to-client sync window (returned inside MatchSyncResponse as `sync`).
 * Lets the client decide whether it needs a fresh snapshot or only missed events.
 */
export interface ServerSyncInfo {
  revision: number;
  latestSequence: number;
  earliestAvailableSequence: number | null;
}

/* ------------------------------------------------------------------ */
/* Server-only authoritative match records (never sent to clients)     */
/* ------------------------------------------------------------------ */

/** Authoritative engine state plus randomness. Server-only. */
export interface MatchPrivateStateRecord {
  matchId: MatchId;
  /** Full Combat V3.1 MatchState: hidden deck orders, hands, queues, concealed locations. */
  state: MatchState;
  rngState: { seed: number; rngState: number };
  updatedAt: IsoTimestamp;
}

/** Complete server-side match bundle used by trusted resolution code (Phase 9C). Server-only. */
export interface AuthoritativeMatchBundle {
  match: OnlineMatchSummary;
  seats: OnlineMatchPlayer[];
  decks: Readonly<Record<Side, OnlineDeckSnapshot>>;
  privateState: MatchPrivateStateRecord;
}

/* ------------------------------------------------------------------ */
/* Turn submission and validation                                      */
/* ------------------------------------------------------------------ */

export interface TurnSubmission {
  matchId: MatchId;
  playerId: PlayerId;
  turnNumber: number;
  /** Ordered committed plan. Only identifiers and lanes leave the client. */
  actions: PlannedPlay[];
  locked: boolean;
  commandId: CommandId;
  submittedAt: IsoTimestamp;
  lockedAt: IsoTimestamp | null;
}

export interface SubmitTurnRequest {
  matchId: MatchId;
  turnNumber: number;
  expectedRevision: number;
  actions: PlannedPlay[];
  /** UUID generated once per lock attempt; reused verbatim on retries. */
  commandId: CommandId;
}

export type OnlineErrorCode =
  | "FORBIDDEN"
  | "INVALID_REQUEST"
  | "UNAUTHENTICATED"
  | "NOT_A_PARTICIPANT"
  | "MATCH_NOT_FOUND"
  | "VERSION_MISMATCH"
  | "ONLINE_DISABLED"
  | "MAINTENANCE"
  | "MATCH_NOT_PLANNING"
  | "MATCH_NOT_PRESENTING"
  | "TURN_MISMATCH"
  | "REVISION_CONFLICT"
  | "DEADLINE_EXPIRED"
  | "SUBMISSION_LOCKED"
  | "COMMAND_ID_CONFLICT"
  | "ILLEGAL_PLAN"
  | "MATCH_ALREADY_FINISHED"
  | "RATE_LIMITED"
  | "SERVER_ERROR";

export interface OnlineErrorResponse {
  ok: false;
  error: OnlineErrorCode;
  message: string;
  stateRevision?: number;
  validationErrors?: string[];
}

export type SubmitTurnResponse =
  | {
      ok: true;
      status: "LOCKED";
      duplicate: boolean;
      resolved: boolean;
      stateRevision: number;
      turnNumber: number;
      submission: TurnSubmission;
    }
  | OnlineErrorResponse;

export interface TurnValidationResult {
  ok: boolean;
  errors: string[];
  /** Sanitized copy containing only cardInstanceId and lane. */
  normalizedActions: PlannedPlay[];
}

export interface ValidateTurnRequest {
  matchId: MatchId;
  turnNumber: number;
  expectedRevision: number;
  actions: PlannedPlay[];
}

export type ValidateTurnResponse =
  | { ok: true; normalizedActions: PlannedPlay[]; stateRevision: number }
  | { ok: false; errors: string[]; stateRevision: number };

export interface PresentationAckRequest {
  matchId: MatchId;
  /** Revision of the PRESENTATION window being acknowledged. */
  revision: number;
  commandId: CommandId;
}

export type PresentationAckResponse =
  | {
      ok: true;
      duplicate: boolean;
      acknowledged: boolean;
      stateRevision: number;
      status: OnlineMatchStatus;
      planningDeadline: IsoTimestamp | null;
    }
  | OnlineErrorResponse;

/* ------------------------------------------------------------------ */
/* Gameplay events and turn resolution                                 */
/* ------------------------------------------------------------------ */

/** One visibility-filtered engine event as stored in match_events. */
export interface OnlineGameplayEvent {
  matchId: MatchId;
  sequence: number;
  turnNumber: number;
  visibility: EventVisibility;
  stateRevision: number;
  event: GameEvent;
  createdAt: IsoTimestamp;
}

/** Result of a resolved turn, delivered to one recipient after redaction. */
export interface TurnResolution {
  matchId: MatchId;
  turnNumber: number;
  /** New state revision produced by this resolution. */
  revision: number;
  status: "PRESENTATION";
  events: OnlineGameplayEvent[];
  result: OnlineMatchResult | null;
  resolvedAt: IsoTimestamp;
}

export interface OnlineMatchResult {
  matchId: MatchId;
  winnerSide: WinnerSide;
  winnerPlayerId: PlayerId | null;
  reason: ResultReason;
  concededBy: Side | null;
  /** Full engine result used for the results screen. */
  result: Result;
  completedAt: IsoTimestamp;
}

/* ------------------------------------------------------------------ */
/* Synchronization messages (Supabase Realtime Broadcast, server→client)*/
/* ------------------------------------------------------------------ */

/**
 * Broadcasts travel on the shared private channel `match:<matchId>`.
 * They carry public signals only (status, revision, event range, deadlines).
 * Private events and each player's hand are always fetched through authorized RPCs.
 */
export interface MatchStartedMessage {
  type: "MATCH_STARTED";
  matchId: MatchId;
  revision: number;
  status: "PLANNING";
  turnNumber: number;
  planningDeadline: IsoTimestamp | null;
  serverTime: IsoTimestamp;
}

export interface TurnLockedMessage {
  type: "TURN_LOCKED";
  matchId: MatchId;
  revision: number;
  turnNumber: number;
  side: Side;
  lockedAt: IsoTimestamp;
  planningDeadline: IsoTimestamp | null;
  serverTime: IsoTimestamp;
}

export interface TurnResolvedMessage {
  type: "TURN_RESOLVED";
  matchId: MatchId;
  revision: number;
  turnNumber: number;
  status: "PRESENTATION" | "COMPLETED";
  eventFromSequence: number;
  eventToSequence: number;
  presentationDeadline: IsoTimestamp | null;
  serverTime: IsoTimestamp;
}

export interface PresentationReadyMessage {
  type: "PRESENTATION_READY";
  matchId: MatchId;
  revision: number;
  status: "PLANNING" | "COMPLETED";
  turnNumber: number;
  planningDeadline: IsoTimestamp | null;
  serverTime: IsoTimestamp;
}

export interface MatchCompletedMessage {
  type: "MATCH_COMPLETED";
  matchId: MatchId;
  revision: number;
  turnNumber: number;
  winnerSide: WinnerSide;
  winnerPlayerId: PlayerId | null;
  resultReason: ResultReason;
  completedAt: IsoTimestamp;
}

export interface MatchAbandonedMessage {
  type: "MATCH_ABANDONED";
  matchId: MatchId;
  revision: number;
  reason: "TIMEOUT" | "LEFT" | "MAINTENANCE";
  serverTime: IsoTimestamp;
}

export interface SyncRequiredMessage {
  type: "SYNC_REQUIRED";
  matchId: MatchId;
  revision: number;
  reason: "REVISION_GAP" | "EVENT_GAP" | "RECONNECT" | "VERSION";
}

export type ServerSyncMessage =
  | MatchStartedMessage
  | TurnLockedMessage
  | TurnResolvedMessage
  | PresentationReadyMessage
  | MatchCompletedMessage
  | MatchAbandonedMessage
  | SyncRequiredMessage;

/* ------------------------------------------------------------------ */
/* Authorized RPC requests: sync and reconnection                      */
/* ------------------------------------------------------------------ */

export interface MatchSyncRequest {
  matchId: MatchId;
  /** Return authorized events with sequence > afterSequence. */
  afterSequence?: number | null;
  knownRevision?: number | null;
}

export type MatchSyncResponse =
  | {
      ok: true;
      state: PlayerVisibleMatchState;
      /** Always returns the current authorized snapshot; events are optional when already up to date. */
      events: OnlineGameplayEvent[];
      latestSequence: number;
      earliestAvailableSequence: number | null;
      /** Server sync window for `decideResync`. */
      sync: ServerSyncInfo;
      fullSnapshot: boolean;
      syncedAt: IsoTimestamp;
    }
  | OnlineErrorResponse;

/** Client-local recovery cursor, safe to keep in sessionStorage for page refresh recovery. */
export interface ReconnectionState {
  matchId: MatchId;
  knownRevision: number;
  lastEventSequence: number;
  /** In-flight command reused verbatim after an interrupted request. */
  pendingCommandId: CommandId | null;
  updatedAt: IsoTimestamp;
}

export interface SyncCursorView {
  revision: number;
  lastEventSequence: number;
}

export interface ServerSyncWindow {
  revision: number;
  latestSequence: number;
  /** Oldest retained match_events sequence, or null when no events exist for the match. */
  earliestAvailableSequence: number | null;
}

export type ResyncDecision =
  | { mode: "UP_TO_DATE" }
  | { mode: "FETCH_EVENTS"; afterSequence: number }
  | {
      mode: "FULL_SNAPSHOT";
      reason: "INVALID_CURSOR" | "CURSOR_AHEAD" | "EVENTS_PRUNED" | "REVISION_MISMATCH";
    };

export type VersionCompatibility =
  | { compatible: true }
  | {
      compatible: false;
      reason: "INVALID_VERSION" | "RULES_VERSION_MISMATCH" | "CONTENT_VERSION_MISMATCH";
    };

/* ------------------------------------------------------------------ */
/* Settings (online_settings row, public read)                         */
/* ------------------------------------------------------------------ */

export interface OnlineSettings {
  onlineEnabled: boolean;
  admissionsEnabled?: boolean;
  matchmakingEnabled: boolean;
  privateRoomsEnabled: boolean;
  maxConcurrentMatchesPerPlayer: number;
  maxActiveMatches: number;
  planningSeconds: number;
  presentationSeconds: number;
  roomTtlMinutes: number;
  queueTtlSeconds: number;
  eventRetentionDays: number;
  idleAbandonHours: number;
}

export type PrivateRoomCode = string;

/* ------------------------------------------------------------------ */
/* Phase 9C authoritative match operation contracts                    */
/* ------------------------------------------------------------------ */

/**
 * One seat assignment supplied to authoritative match initialization.
 * The server verifies ownership of `deckId` by `playerId` and rejects any
 * seed, deck order, faction override or state supplied by the client.
 */
export interface AuthoritativeSeatAssignment {
  playerId: PlayerId;
  deckId: string;
}

export interface CreateMatchRequest {
  /** Optional idempotency key from the trusted server caller. */
  matchId?: MatchId;
  guardian: AuthoritativeSeatAssignment;
  shadow: AuthoritativeSeatAssignment;
  /** Phase 9D supplies room/matchmaking matches through the same server routine. */
  matchType?: MatchType;
  rulesVersion?: string;
  contentVersion?: string;
}

export type CreateMatchResponse =
  | {
      ok: true;
      matchId: MatchId;
      duplicate: boolean;
      /** Guardian projection for the trusted caller. Players fetch their view via match-sync. */
      state: PlayerVisibleMatchState;
    }
  | OnlineErrorResponse;

export interface ResolveTurnRequest {
  matchId: MatchId;
  turnNumber: number;
  /** Optional CAS guard; when omitted the server uses the revision loaded from the snapshot. */
  expectedRevision?: number;
}

export type ResolveTurnResponse =
  | {
      ok: true;
      resolved: boolean;
      status: OnlineMatchStatus;
      stateRevision: number;
      turnNumber: number;
      /** Visibility-filtered resolution for the caller when this request committed it. */
      resolution: TurnResolution | null;
      state: PlayerVisibleMatchState;
    }
  | OnlineErrorResponse;

export interface MatchEventsRequest {
  matchId: MatchId;
  /** Return authorized events with sequence > afterSequence. */
  afterSequence?: number | null;
  /** Page size (server clamps to 1..500). */
  limit?: number;
}

export type MatchEventsResponse =
  | {
      ok: true;
      events: OnlineGameplayEvent[];
      latestSequence: number;
      earliestAvailableSequence: number | null;
      hasMore: boolean;
    }
  | OnlineErrorResponse;

export interface ConcedeMatchRequest {
  matchId: MatchId;
  expectedRevision?: number;
  /** UUID generated once per concession attempt; reused on retries. */
  commandId: CommandId;
}

export type ConcedeMatchResponse =
  | {
      ok: true;
      duplicate: boolean;
      stateRevision: number;
      result: OnlineMatchResult;
      events: OnlineGameplayEvent[];
      state: PlayerVisibleMatchState;
    }
  | OnlineErrorResponse;

/** Grouped Edge Function operations (single `match-api` function). */
export const MATCH_API_OPERATIONS = [
  "create-match",
  "match-sync",
  "match-events",
  "submit-turn",
  "resolve-turn",
  "presentation-ack",
  "concede",
] as const;
export type MatchApiOperation = (typeof MATCH_API_OPERATIONS)[number];

export interface MatchApiEnvelope {
  operation: MatchApiOperation;
  /** Operation-specific request matching the protocol type for that operation. */
  request: unknown;
}
