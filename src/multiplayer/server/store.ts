/**
 * Server-only storage port for Phase 9C authoritative combat.
 * Implementations: Supabase service-role RPC adapter (Edge Function) and the
 * transactional in-memory adapter used by deterministic local tests.
 */
import type { MatchState, PlannedPlay, Result, Side } from "../../engine/types";
import type {
  CommandId,
  IsoTimestamp,
  MatchId,
  OnlineDeckSnapshot,
  OnlineErrorCode,
  OnlineGameplayEvent,
  OnlineMatchPlayer,
  OnlineMatchStatus,
  OnlineMatchSummary,
  OnlineSettings,
  OpponentIdentity,
  PlayerId,
  ResultReason,
  ServerSyncMessage,
  TurnSubmission,
  WinnerSide,
} from "../protocol";
import type { StoredEventDraft } from "./combat";

export interface ServerSeat extends OnlineMatchPlayer {
  /** Server-only private snapshot; never projected to clients. */
  deckSnapshot: OnlineDeckSnapshot;
}

export interface ServerMatchSnapshot {
  match: OnlineMatchSummary;
  seats: ServerSeat[];
  /** Full authoritative engine state (hidden hands, deck order, seed, RNG cursor). */
  state: MatchState;
  identities: Record<string, OpponentIdentity>;
  /** All turn submissions for the match (server-only; filtered per caller by operations). */
  submissions: TurnSubmission[];
  latestEventSequence: number;
  earliestEventSequence: number | null;
  resolutionRange: { turnNumber: number; fromSequence: number; toSequence: number } | null;
  concessionCommandId: CommandId | null;
  inactivityLimit?: number;
}

export interface StoreProfile {
  userId: PlayerId;
  username: string;
  displayName: string;
  avatarAssetId: string | null;
}

export interface StoreDeck {
  deckId: string;
  name: string;
  faction: Side;
  cardIds: string[];
}

export interface CreateMatchStoreInput {
  matchId: MatchId;
  rulesVersion: string;
  contentVersion: string;
  matchType: "PRIVATE" | "MATCHMAKING";
  seats: Array<{ playerId: PlayerId; faction: Side; deckSnapshot: OnlineDeckSnapshot }>;
  state: MatchState;
  events: StoredEventDraft[];
  planningDeadline: IsoTimestamp;
  nowIso: IsoTimestamp;
}

export type CreateMatchStoreResult = { status: "CREATED" | "EXISTS" };

export interface LockSubmissionStoreInput {
  matchId: MatchId;
  playerId: PlayerId;
  turnNumber: number;
  expectedRevision: number;
  actions: PlannedPlay[];
  commandId: CommandId;
  nowIso: IsoTimestamp;
}

export type LockSubmissionStoreResult =
  | {
      status: "LOCKED" | "DUPLICATE";
      bothLocked: boolean;
      stateRevision: number;
      submission: TurnSubmission;
    }
  | { status: "REJECT"; error: OnlineErrorCode; stateRevision?: number };

export interface ClaimResolutionStoreInput {
  matchId: MatchId;
  expectedRevision: number;
  ownerToken: CommandId;
  nowMs: number;
  leaseSeconds: number;
}

export type ClaimResolutionStoreResult =
  | { status: "CLAIMED"; stateRevision: number; turnNumber: number; resumed: boolean }
  | { status: "BUSY"; stateRevision: number }
  | { status: "NOT_READY"; stateRevision: number; matchStatus: OnlineMatchStatus }
  | { status: "ALREADY_RESOLVED"; stateRevision: number; matchStatus: OnlineMatchStatus }
  | { status: "REVISION_CONFLICT"; stateRevision: number }
  | { status: "MATCH_NOT_FOUND" };

export interface CommitResolutionStoreInput {
  matchId: MatchId;
  ownerToken: CommandId;
  expectedRevision: number;
  newState: MatchState;
  events: StoredEventDraft[];
  resolvedTurn: number;
  presentationDeadline: IsoTimestamp;
  result: Result | null;
  nowIso: IsoTimestamp;
}

export type CommitResolutionStoreResult =
  | { status: "COMMITTED"; stateRevision: number; fromSequence: number | null; toSequence: number | null }
  | { status: "LOST_CLAIM"; stateRevision: number; matchStatus: OnlineMatchStatus }
  | { status: "MATCH_NOT_FOUND" };

export interface AckPresentationStoreInput {
  matchId: MatchId;
  playerId: PlayerId;
  revision: number;
  commandId: CommandId;
  planningDeadline: IsoTimestamp;
  nowIso: IsoTimestamp;
}

export type AckPresentationStoreResult =
  | { status: "WAITING"; duplicate: boolean; stateRevision: number; acknowledgedRevision: number }
  | {
      status: "PLANNING";
      duplicate: boolean;
      stateRevision: number;
      currentTurn: number;
      planningDeadline: IsoTimestamp;
    }
  | {
      status: "COMPLETED";
      duplicate: boolean;
      stateRevision: number;
      currentTurn: number;
      completedAt: IsoTimestamp;
      winnerSide: WinnerSide;
      winnerPlayerId: PlayerId | null;
      resultReason: ResultReason;
    }
  | { status: "REJECT"; error: OnlineErrorCode; stateRevision?: number };

export interface CompleteConcessionStoreInput {
  matchId: MatchId;
  playerId: PlayerId;
  expectedRevision: number;
  commandId: CommandId;
  newState: MatchState;
  events: StoredEventDraft[];
  result: Result;
  nowIso: IsoTimestamp;
}

export type CompleteConcessionStoreResult =
  | { status: "COMMITTED"; stateRevision: number; fromSequence: number | null; toSequence: number | null }
  | { status: "DUPLICATE"; stateRevision: number }
  | { status: "REJECT"; error: OnlineErrorCode; stateRevision?: number }
  | { status: "MATCH_NOT_FOUND" };

export interface FetchEventsStoreInput {
  matchId: MatchId;
  actorId: PlayerId;
  afterSequence: number;
  limit: number;
}

export type FetchEventsStoreResult =
  | {
      status: "OK";
      events: OnlineGameplayEvent[];
      latestSequence: number;
      earliestAvailableSequence: number | null;
      hasMore: boolean;
    }
  | { status: "NOT_A_PARTICIPANT" };

export interface MatchStore {
  /** Resolves a verified Supabase JWT (or test token) to an Auth user id. */
  authenticate(accessToken: string): Promise<PlayerId | null>;
  getSettings(): Promise<OnlineSettings>;
  getProfile(userId: PlayerId): Promise<StoreProfile | null>;
  getDeckForOwner(deckId: string, ownerId: PlayerId): Promise<StoreDeck | null>;
  createMatch(input: CreateMatchStoreInput): Promise<CreateMatchStoreResult>;
  loadMatch(matchId: MatchId): Promise<ServerMatchSnapshot | null>;
  lockSubmission(input: LockSubmissionStoreInput): Promise<LockSubmissionStoreResult>;
  claimResolution(input: ClaimResolutionStoreInput): Promise<ClaimResolutionStoreResult>;
  commitResolution(input: CommitResolutionStoreInput): Promise<CommitResolutionStoreResult>;
  ackPresentation(input: AckPresentationStoreInput): Promise<AckPresentationStoreResult>;
  completeConcession(input: CompleteConcessionStoreInput): Promise<CompleteConcessionStoreResult>;
  fetchEvents(input: FetchEventsStoreInput): Promise<FetchEventsStoreResult>;
  /** Publishes a public synchronization signal; failures are non-fatal. */
  publishSignal(matchId: MatchId, message: ServerSyncMessage): Promise<void>;
  reconcileDeadline?(matchId: MatchId, actorId: PlayerId | null): Promise<{ resolve?: boolean; revision?: number; turn?: number; advanced?: boolean }>;
  dueTimedMatches?(): Promise<MatchId[]>;
}

/** Server-side settings defaults mirror the SQL singleton row. */
export const DEFAULT_ONLINE_SETTINGS: OnlineSettings = {
  onlineEnabled: true,
  matchmakingEnabled: true,
  privateRoomsEnabled: true,
  maxConcurrentMatchesPerPlayer: 1,
  maxActiveMatches: 200,
  planningSeconds: 45,
  presentationSeconds: 10,
  roomTtlMinutes: 15,
  queueTtlSeconds: 90,
  eventRetentionDays: 14,
  idleAbandonHours: 24,
};

export const RESOLUTION_LEASE_SECONDS = 30;
