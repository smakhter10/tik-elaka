/**
 * Supabase service-role adapter for the Phase 9C MatchStore port.
 *
 * Runs only inside the trusted Edge Function (never bundled into the browser app).
 * The Supabase JS client is injected structurally so this module stays free of
 * Deno/npm imports and can be bundled into `supabase/functions/_shared`.
 */
import type { MatchState, PlannedPlay, Result } from "../../engine/types";
import { matchChannelTopic } from "../helpers";
import { isQuickMatchOpponent } from "./quickMatchOpponent";
import {
  DEFAULT_ONLINE_SETTINGS,
  type AckPresentationStoreInput,
  type AckPresentationStoreResult,
  type ClaimResolutionStoreInput,
  type ClaimResolutionStoreResult,
  type CommitResolutionStoreInput,
  type CommitResolutionStoreResult,
  type CompleteConcessionStoreInput,
  type CompleteConcessionStoreResult,
  type CreateMatchStoreInput,
  type CreateMatchStoreResult,
  type FetchEventsStoreInput,
  type FetchEventsStoreResult,
  type LockSubmissionStoreInput,
  type LockSubmissionStoreResult,
  type MatchStore,
  type ServerMatchSnapshot,
  type ServerSeat,
  type StoreDeck,
  type StoreProfile,
} from "./store";
import type {
  CommandId,
  EventVisibility,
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

type SupabaseRpcResponse = { data: any; error: any };

export interface SupabaseLikeClient {
  rpc(fn: string, params?: Record<string, unknown>): PromiseLike<SupabaseRpcResponse>;
  from(table: string): any;
  auth: {
    getUser(jwt?: string): Promise<{ data: { user: { id?: string } | null }; error: any }>;
  };
}

export interface SupabaseMatchStoreOptions {
  supabaseUrl: string;
  serviceRoleKey: string;
  fetchImpl?: typeof fetch;
}

function normalizeIso(value: unknown): IsoTimestamp {
  if (typeof value === "number" && Number.isFinite(value)) return new Date(value).toISOString();
  if (typeof value !== "string" || value.length === 0) return new Date(0).toISOString();
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : value;
}

function normalizeIsoOrNull(value: unknown): IsoTimestamp | null {
  if (value === null || value === undefined || value === "") return null;
  return normalizeIso(value);
}

function mapErrorCode(value: unknown): OnlineErrorCode {
  const known: OnlineErrorCode[] = [
    "INVALID_REQUEST",
    "UNAUTHENTICATED",
    "NOT_A_PARTICIPANT",
    "MATCH_NOT_FOUND",
    "VERSION_MISMATCH",
    "ONLINE_DISABLED",
    "MATCH_NOT_PLANNING",
    "MATCH_NOT_PRESENTING",
    "TURN_MISMATCH",
    "REVISION_CONFLICT",
    "DEADLINE_EXPIRED",
    "SUBMISSION_LOCKED",
    "COMMAND_ID_CONFLICT",
    "ILLEGAL_PLAN",
    "MATCH_ALREADY_FINISHED",
    "RATE_LIMITED",
    "SERVER_ERROR",
  ];
  return typeof value === "string" && (known as string[]).includes(value)
    ? (value as OnlineErrorCode)
    : "SERVER_ERROR";
}

function mapSubmission(raw: any): TurnSubmission {
  return {
    matchId: String(raw.matchId),
    playerId: String(raw.playerId),
    turnNumber: Number(raw.turnNumber),
    actions: Array.isArray(raw.actions) ? (raw.actions as PlannedPlay[]).map((play) => ({ cardInstanceId: play.cardInstanceId, lane: play.lane })) : [],
    locked: Boolean(raw.locked),
    commandId: String(raw.commandId),
    submittedAt: normalizeIso(raw.submittedAt),
    lockedAt: normalizeIsoOrNull(raw.lockedAt),
  };
}

function mapEvent(raw: any): OnlineGameplayEvent {
  return {
    matchId: String(raw.matchId),
    sequence: Number(raw.sequence),
    turnNumber: Number(raw.turnNumber),
    visibility: raw.visibility as EventVisibility,
    stateRevision: Number(raw.stateRevision),
    event: raw.event,
    createdAt: normalizeIso(raw.createdAt),
  };
}

function mapSnapshot(data: any): ServerMatchSnapshot | null {
  if (!data || data.status !== "OK" || !data.match || !data.state) return null;
  const rawMatch = data.match;
  const match: OnlineMatchSummary = {
    matchId: String(rawMatch.matchId),
    matchType: rawMatch.matchType,
    rulesVersion: String(rawMatch.rulesVersion),
    contentVersion: String(rawMatch.contentVersion),
    status: rawMatch.status as OnlineMatchStatus,
    currentTurn: Number(rawMatch.currentTurn),
    ...(rawMatch.timed === true ? { timed: true } : {}),
    stateRevision: Number(rawMatch.stateRevision),
    planningDeadline: normalizeIsoOrNull(rawMatch.planningDeadline),
    presentationDeadline: normalizeIsoOrNull(rawMatch.presentationDeadline),
    winnerSide: (rawMatch.winnerSide ?? null) as WinnerSide | null,
    winnerPlayerId: (rawMatch.winnerPlayerId ?? null) as PlayerId | null,
    resultReason: (rawMatch.resultReason ?? null) as ResultReason | null,
    createdAt: normalizeIso(rawMatch.createdAt),
    startedAt: normalizeIsoOrNull(rawMatch.startedAt),
    completedAt: normalizeIsoOrNull(rawMatch.completedAt),
    lastActivityAt: normalizeIso(rawMatch.lastActivityAt),
  };
  const seats: ServerSeat[] = (Array.isArray(data.seats) ? data.seats : []).map((seat: any) => {
    const base: OnlineMatchPlayer & { deckSnapshot: OnlineDeckSnapshot } = {
      matchId: String(seat.matchId),
      playerId: String(seat.playerId),
      faction: seat.faction,
      participationStatus: seat.participationStatus,
      acknowledgedRevision: Number(seat.acknowledgedRevision),
      joinedAt: normalizeIso(seat.joinedAt),
      lastSeenAt: normalizeIso(seat.lastSeenAt),
      ...(rawMatch.timed === true ? { missedTurns: Number(seat.missedTurns ?? 0) } : {}),
      deckSnapshot: seat.deckSnapshot as OnlineDeckSnapshot,
    };
    return base;
  });
  const submissions: TurnSubmission[] = (Array.isArray(data.submissions) ? data.submissions : []).map(mapSubmission);
  const range = data.resolutionRange;
  return {
    match,
    seats,
    state: data.state as MatchState,
    identities: (data.identities ?? {}) as Record<string, OpponentIdentity>,
    submissions,
    latestEventSequence: Number(data.latestEventSequence ?? 0),
    earliestEventSequence:
      data.earliestEventSequence === null || data.earliestEventSequence === undefined
        ? null
        : Number(data.earliestEventSequence),
    resolutionRange:
      range && typeof range === "object"
        ? {
            turnNumber: Number(range.turnNumber),
            fromSequence: Number(range.fromSequence),
            toSequence: Number(range.toSequence),
          }
        : null,
    concessionCommandId: data.concessionCommandId ? String(data.concessionCommandId) : null,
    ...(rawMatch.timed === true ? { inactivityLimit: Number(rawMatch.inactivityLimit ?? 2) } : {}),
  };
}

export function draftPayload(events: CreateMatchStoreInput["events"]): Array<Record<string, unknown>> {
  return events.map((draft) => ({
    turnNumber: draft.turnNumber,
    visibility: draft.visibility,
    eventType: draft.eventType,
    event: draft.event,
  }));
}

export function createSupabaseMatchStore(
  client: SupabaseLikeClient,
  options: SupabaseMatchStoreOptions,
): MatchStore {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const rpc = async (fn: string, params?: Record<string, unknown>): Promise<any> => {
    const { data, error } = await client.rpc(fn, params);
    if (error) throw new Error(`RPC ${fn} failed`);
    return data ?? {};
  };

  return {
    async reconcileDeadline(matchId, actorId) {
      return await rpc("reconcile_online_deadline", { p_match_id: matchId, p_actor: actorId });
    },
    async dueTimedMatches() {
      const { data, error } = await client.rpc("due_online_matches");
      if (error || !Array.isArray(data)) throw new Error("Deadline batch unavailable");
      return data;
    },
    async authenticate(accessToken: string): Promise<PlayerId | null> {
      if (typeof accessToken !== "string" || accessToken.length === 0) return null;
      const { data, error } = await client.auth.getUser(accessToken);
      if (error || !data?.user?.id || isQuickMatchOpponent(String(data.user.id))) return null;
      return String(data.user.id);
    },

    async getSettings(): Promise<OnlineSettings> {
      try {
        const { data, error } = await client
          .from("online_settings")
          .select("*")
          .eq("id", 1)
          .maybeSingle();
        if (error || !data) return { ...DEFAULT_ONLINE_SETTINGS, onlineEnabled: false };
        return {
          onlineEnabled: Boolean(data.online_enabled),
          ...(data.admissions_enabled === false ? { admissionsEnabled: false } : {}),
          matchmakingEnabled: Boolean(data.matchmaking_enabled),
          privateRoomsEnabled: Boolean(data.private_rooms_enabled),
          maxConcurrentMatchesPerPlayer: Number(data.max_concurrent_matches_per_player),
          maxActiveMatches: Number(data.max_active_matches),
          planningSeconds: Number(data.planning_seconds),
          presentationSeconds: Number(data.presentation_seconds),
          roomTtlMinutes: Number(data.room_ttl_minutes),
          queueTtlSeconds: Number(data.queue_ttl_seconds),
          eventRetentionDays: Number(data.event_retention_days),
          idleAbandonHours: Number(data.idle_abandon_hours),
        };
      } catch {
        return { ...DEFAULT_ONLINE_SETTINGS, onlineEnabled: false };
      }
    },

    async getProfile(userId: PlayerId): Promise<StoreProfile | null> {
      const { data, error } = await client
        .from("profiles")
        .select("user_id, username, display_name, avatar_asset_id")
        .eq("user_id", userId)
        .maybeSingle();
      if (error || !data) return null;
      return {
        userId: String(data.user_id),
        username: String(data.username),
        displayName: String(data.display_name),
        avatarAssetId: data.avatar_asset_id ? String(data.avatar_asset_id) : null,
      };
    },

    async getDeckForOwner(deckId: string, ownerId: PlayerId): Promise<StoreDeck | null> {
      const { data, error } = await client
        .from("player_decks")
        .select("id, name, faction, card_ids")
        .eq("id", deckId)
        .eq("owner_id", ownerId)
        .maybeSingle();
      if (error || !data) return null;
      return {
        deckId: String(data.id),
        name: String(data.name),
        faction: data.faction,
        cardIds: Array.isArray(data.card_ids) ? data.card_ids.map(String) : [],
      };
    },

    async createMatch(input: CreateMatchStoreInput): Promise<CreateMatchStoreResult> {
      const guardian = input.seats.find((seat) => seat.faction === "GUARDIAN");
      const shadow = input.seats.find((seat) => seat.faction === "SHADOW");
      if (!guardian || !shadow) throw new Error("createMatch requires both seats");
      const data = await rpc("create_authoritative_match", {
        p_match_id: input.matchId,
        p_rules_version: input.rulesVersion,
        p_content_version: input.contentVersion,
        p_match_type: input.matchType,
        p_guardian_id: guardian.playerId,
        p_shadow_id: shadow.playerId,
        p_guardian_deck: guardian.deckSnapshot,
        p_shadow_deck: shadow.deckSnapshot,
        p_state: input.state,
        p_events: draftPayload(input.events),
        p_planning_deadline: input.planningDeadline,
        p_now: input.nowIso,
      });
      if (data.status === "EXISTS") return { status: "EXISTS" };
      if (data.status === "CREATED") return { status: "CREATED" };
      throw new Error("create_authoritative_match failed");
    },

    async loadMatch(matchId: MatchId): Promise<ServerMatchSnapshot | null> {
      const data = await rpc("get_match_server_snapshot", { p_match_id: matchId });
      return mapSnapshot(data);
    },

    async lockSubmission(input: LockSubmissionStoreInput): Promise<LockSubmissionStoreResult> {
      const data = await rpc("lock_online_turn_submission", {
        p_match_id: input.matchId,
        p_player_id: input.playerId,
        p_turn: input.turnNumber,
        p_expected_revision: input.expectedRevision,
        p_actions: input.actions,
        p_command_id: input.commandId,
        p_now: input.nowIso,
      });
      if (data.status === "LOCKED" || data.status === "DUPLICATE") {
        return {
          status: data.status,
          bothLocked: Boolean(data.bothLocked),
          stateRevision: Number(data.stateRevision),
          submission: mapSubmission(data.submission),
        };
      }
      return {
        status: "REJECT",
        error: mapErrorCode(data.status),
        ...(data.stateRevision !== undefined ? { stateRevision: Number(data.stateRevision) } : {}),
      };
    },

    async claimResolution(input: ClaimResolutionStoreInput): Promise<ClaimResolutionStoreResult> {
      const data = await rpc("claim_match_resolution", {
        p_match_id: input.matchId,
        p_expected_revision: input.expectedRevision,
        p_owner: input.ownerToken,
        p_now: new Date(input.nowMs).toISOString(),
        p_lease_seconds: input.leaseSeconds,
      });
      switch (data.status) {
        case "CLAIMED":
          return {
            status: "CLAIMED",
            stateRevision: Number(data.stateRevision),
            turnNumber: Number(data.turnNumber),
            resumed: Boolean(data.resumed),
          };
        case "BUSY":
          return { status: "BUSY", stateRevision: Number(data.stateRevision) };
        case "NOT_READY":
          return {
            status: "NOT_READY",
            stateRevision: Number(data.stateRevision),
            matchStatus: data.matchStatus as OnlineMatchStatus,
          };
        case "ALREADY_RESOLVED":
          return {
            status: "ALREADY_RESOLVED",
            stateRevision: Number(data.stateRevision),
            matchStatus: data.matchStatus as OnlineMatchStatus,
          };
        case "REVISION_CONFLICT":
          return { status: "REVISION_CONFLICT", stateRevision: Number(data.stateRevision) };
        default:
          return { status: "MATCH_NOT_FOUND" };
      }
    },

    async commitResolution(input: CommitResolutionStoreInput): Promise<CommitResolutionStoreResult> {
      const data = await rpc("commit_match_resolution", {
        p_match_id: input.matchId,
        p_owner: input.ownerToken,
        p_expected_revision: input.expectedRevision,
        p_new_state: input.newState,
        p_events: draftPayload(input.events),
        p_resolved_turn: input.resolvedTurn,
        p_presentation_deadline: input.presentationDeadline,
        p_result: input.result as Result | null,
        p_now: input.nowIso,
      });
      if (data.status === "COMMITTED") {
        return {
          status: "COMMITTED",
          stateRevision: Number(data.stateRevision),
          fromSequence: data.fromSequence === null || data.fromSequence === undefined ? null : Number(data.fromSequence),
          toSequence: data.toSequence === null || data.toSequence === undefined ? null : Number(data.toSequence),
        };
      }
      if (data.status === "LOST_CLAIM") {
        return {
          status: "LOST_CLAIM",
          stateRevision: Number(data.stateRevision),
          matchStatus: data.matchStatus as OnlineMatchStatus,
        };
      }
      return { status: "MATCH_NOT_FOUND" };
    },

    async ackPresentation(input: AckPresentationStoreInput): Promise<AckPresentationStoreResult> {
      const data = await rpc("ack_match_presentation", {
        p_match_id: input.matchId,
        p_player_id: input.playerId,
        p_revision: input.revision,
        p_command_id: input.commandId,
        p_planning_deadline: input.planningDeadline,
        p_now: input.nowIso,
      });
      if (data.status === "WAITING") {
        return {
          status: "WAITING",
          duplicate: Boolean(data.duplicate),
          stateRevision: Number(data.stateRevision),
          acknowledgedRevision: Number(data.acknowledgedRevision),
        };
      }
      if (data.status === "PLANNING") {
        return {
          status: "PLANNING",
          duplicate: Boolean(data.duplicate),
          stateRevision: Number(data.stateRevision),
          currentTurn: Number(data.currentTurn),
          planningDeadline: normalizeIso(data.planningDeadline),
        };
      }
      if (data.status === "COMPLETED") {
        return {
          status: "COMPLETED",
          duplicate: Boolean(data.duplicate),
          stateRevision: Number(data.stateRevision),
          currentTurn: Number(data.currentTurn),
          completedAt: normalizeIso(data.completedAt),
          winnerSide: data.winnerSide as WinnerSide,
          winnerPlayerId: (data.winnerPlayerId ?? null) as PlayerId | null,
          resultReason: data.resultReason as ResultReason,
        };
      }
      return {
        status: "REJECT",
        error: mapErrorCode(data.status),
        ...(data.stateRevision !== undefined ? { stateRevision: Number(data.stateRevision) } : {}),
      };
    },

    async completeConcession(input: CompleteConcessionStoreInput): Promise<CompleteConcessionStoreResult> {
      const data = await rpc("complete_match_concession", {
        p_match_id: input.matchId,
        p_player_id: input.playerId,
        p_expected_revision: input.expectedRevision,
        p_command_id: input.commandId,
        p_new_state: input.newState,
        p_events: draftPayload(input.events),
        p_result: input.result,
        p_now: input.nowIso,
      });
      if (data.status === "COMMITTED") {
        return {
          status: "COMMITTED",
          stateRevision: Number(data.stateRevision),
          fromSequence: data.fromSequence === null || data.fromSequence === undefined ? null : Number(data.fromSequence),
          toSequence: data.toSequence === null || data.toSequence === undefined ? null : Number(data.toSequence),
        };
      }
      if (data.status === "DUPLICATE") {
        return { status: "DUPLICATE", stateRevision: Number(data.stateRevision) };
      }
      if (data.status === "MATCH_NOT_FOUND") return { status: "MATCH_NOT_FOUND" };
      return {
        status: "REJECT",
        error: mapErrorCode(data.status),
        ...(data.stateRevision !== undefined ? { stateRevision: Number(data.stateRevision) } : {}),
      };
    },

    async fetchEvents(input: FetchEventsStoreInput): Promise<FetchEventsStoreResult> {
      const data = await rpc("fetch_authorized_match_events", {
        p_match_id: input.matchId,
        p_actor_id: input.actorId,
        p_after_sequence: input.afterSequence,
        p_limit: input.limit,
      });
      if (data.status !== "OK") return { status: "NOT_A_PARTICIPANT" };
      return {
        status: "OK",
        events: (Array.isArray(data.events) ? data.events : []).map(mapEvent),
        latestSequence: Number(data.latestSequence ?? 0),
        earliestAvailableSequence:
          data.earliestAvailableSequence === null || data.earliestAvailableSequence === undefined
            ? null
            : Number(data.earliestAvailableSequence),
        hasMore: Boolean(data.hasMore),
      };
    },

    async publishSignal(matchId: MatchId, message: ServerSyncMessage): Promise<void> {
      if (typeof fetchImpl !== "function") return;
      const topic = matchChannelTopic(matchId);
      const response = await fetchImpl(`${options.supabaseUrl.replace(/\/+$/, "")}/realtime/v1/api/broadcast`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: options.serviceRoleKey,
          Authorization: `Bearer ${options.serviceRoleKey}`,
        },
        body: JSON.stringify({
          messages: [{ topic, event: "match_sync", payload: message, private: true }],
        }),
      });
      if (!response.ok) throw new Error(`Realtime broadcast failed: ${response.status}`);
    },
  };
}

export type { CommandId };
