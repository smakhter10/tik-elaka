/**
 * Deterministic in-memory MatchStore used by local Phase 9C tests.
 *
 * It mirrors the transactional semantics of the SQL RPCs in
 * `20261228000500_authoritative_combat.sql`: synchronous mutation methods act as
 * row-locked transactions, command ids are unique, resolution is lease-guarded and
 * events are visibility-filtered on read. This is a local harness, not a substitute
 * for applying and testing the SQL against a live Supabase project.
 */
import type { MatchState, PlannedPlay, Result, Side } from "../../engine/types";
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
  OnlineGameplayEvent,
  OnlineMatchPlayer,
  OnlineMatchSummary,
  OnlineSettings,
  PlayerId,
  ServerSyncMessage,
  TurnSubmission,
} from "../protocol";
import { samePlanActions } from "../submission";

interface MemoryAck {
  playerId: PlayerId;
  revision: number;
  commandId: string;
  ackedAt: string;
}

interface MemoryMatch {
  summary: OnlineMatchSummary;
  seats: ServerSeat[];
  state: MatchState;
  submissions: TurnSubmission[];
  events: OnlineGameplayEvent[];
  acks: MemoryAck[];
  result: Result | null;
  resolutionOwner: string | null;
  resolutionLeaseExpiresAtMs: number | null;
  resolutionRange: { turnNumber: number; fromSequence: number; toSequence: number } | null;
  concessionCommandId: string | null;
  concessionSide: Side | null;
}

export interface MemoryStoreSeed {
  /** access token -> Auth user id */
  tokens?: Record<string, PlayerId>;
  profiles?: StoreProfile[];
  decks?: Array<StoreDeck & { ownerId: PlayerId }>;
  settings?: Partial<OnlineSettings>;
}

export class InMemoryMatchStore implements MatchStore {
  private readonly tokens = new Map<string, PlayerId>();
  private readonly profiles = new Map<PlayerId, StoreProfile>();
  private readonly decks = new Map<string, StoreDeck & { ownerId: PlayerId }>();
  private readonly matches = new Map<string, MemoryMatch>();
  private settings: OnlineSettings;
  readonly publishedSignals: Array<{ matchId: string; message: ServerSyncMessage }> = [];

  constructor(seed: MemoryStoreSeed = {}) {
    for (const [token, userId] of Object.entries(seed.tokens ?? {})) {
      this.tokens.set(token, userId);
    }
    for (const profile of seed.profiles ?? []) {
      this.profiles.set(profile.userId, { ...profile });
    }
    for (const deck of seed.decks ?? []) {
      this.decks.set(`${deck.ownerId}:${deck.deckId}`, { ...deck, cardIds: [...deck.cardIds] });
    }
    this.settings = { ...DEFAULT_ONLINE_SETTINGS, ...(seed.settings ?? {}) };
  }

  async authenticate(accessToken: string): Promise<PlayerId | null> {
    return this.tokens.get(accessToken) ?? null;
  }

  async getSettings(): Promise<OnlineSettings> {
    return { ...this.settings };
  }

  setSettings(patch: Partial<OnlineSettings>): void {
    this.settings = { ...this.settings, ...patch };
  }

  async getProfile(userId: PlayerId): Promise<StoreProfile | null> {
    const profile = this.profiles.get(userId);
    return profile ? { ...profile } : null;
  }

  async getDeckForOwner(deckId: string, ownerId: PlayerId): Promise<StoreDeck | null> {
    const deck = this.decks.get(`${ownerId}:${deckId}`);
    if (!deck) return null;
    return {
      deckId: deck.deckId,
      name: deck.name,
      faction: deck.faction,
      cardIds: [...deck.cardIds],
    };
  }

  private requireParticipant(matchId: string, playerId: PlayerId): MemoryMatch | null {
    const match = this.matches.get(matchId);
    if (!match) return null;
    return match.seats.some((seat) => seat.playerId === playerId) ? match : null;
  }

  async createMatch(input: CreateMatchStoreInput): Promise<CreateMatchStoreResult> {
    if (this.matches.has(input.matchId)) return { status: "EXISTS" };
    const seats: ServerSeat[] = input.seats.map((seat) => ({
      matchId: input.matchId,
      playerId: seat.playerId,
      faction: seat.faction,
      participationStatus: "ACTIVE",
      acknowledgedRevision: 0,
      joinedAt: input.nowIso,
      lastSeenAt: input.nowIso,
      deckSnapshot: structuredClone(seat.deckSnapshot),
    }));
    const events: OnlineGameplayEvent[] = input.events.map((draft, index) => ({
      matchId: input.matchId,
      sequence: index + 1,
      turnNumber: draft.turnNumber,
      visibility: draft.visibility,
      stateRevision: 1,
      event: structuredClone(draft.event),
      createdAt: input.nowIso,
    }));
    const summary: OnlineMatchSummary = {
      matchId: input.matchId,
      matchType: input.matchType,
      rulesVersion: input.rulesVersion,
      contentVersion: input.contentVersion,
      status: "PLANNING",
      currentTurn: 1,
      stateRevision: 1,
      planningDeadline: input.planningDeadline,
      presentationDeadline: null,
      winnerSide: null,
      winnerPlayerId: null,
      resultReason: null,
      createdAt: input.nowIso,
      startedAt: input.nowIso,
      completedAt: null,
      lastActivityAt: input.nowIso,
    };
    this.matches.set(input.matchId, {
      summary,
      seats,
      state: structuredClone(input.state),
      submissions: [],
      events,
      acks: [],
      result: null,
      resolutionOwner: null,
      resolutionLeaseExpiresAtMs: null,
      resolutionRange: null,
      concessionCommandId: null,
      concessionSide: null,
    });
    return { status: "CREATED" };
  }

  async loadMatch(matchId: string): Promise<ServerMatchSnapshot | null> {
    const match = this.matches.get(matchId);
    if (!match) return null;
    const identities: ServerMatchSnapshot["identities"] = {};
    for (const seat of match.seats) {
      const profile = this.profiles.get(seat.playerId);
      if (profile) {
        identities[seat.playerId] = {
          userId: profile.userId,
          username: profile.username,
          displayName: profile.displayName,
          avatarAssetId: profile.avatarAssetId,
        };
      }
    }
    const sortedEvents = match.events.slice().sort((a, b) => a.sequence - b.sequence);
    return structuredClone({
      match: match.summary,
      seats: match.seats,
      state: match.state,
      identities,
      submissions: match.submissions,
      latestEventSequence: sortedEvents.length > 0 ? sortedEvents[sortedEvents.length - 1]!.sequence : 0,
      earliestEventSequence: sortedEvents.length > 0 ? sortedEvents[0]!.sequence : null,
      resolutionRange: match.resolutionRange,
      concessionCommandId: match.concessionCommandId,
    });
  }

  private commandIdExists(commandId: string, includeSubmissions: boolean, includeAcks: boolean): boolean {
    for (const match of this.matches.values()) {
      if (includeSubmissions && match.submissions.some((row) => row.commandId === commandId)) return true;
      if (includeAcks && match.acks.some((ack) => ack.commandId === commandId)) return true;
    }
    return false;
  }

  async lockSubmission(input: LockSubmissionStoreInput): Promise<LockSubmissionStoreResult> {
    const match = this.matches.get(input.matchId);
    if (!match) return { status: "REJECT", error: "MATCH_NOT_FOUND" };
    if (!match.seats.some((seat) => seat.playerId === input.playerId)) {
      return { status: "REJECT", error: "NOT_A_PARTICIPANT" };
    }
    const existing = match.submissions.find(
      (row) => row.playerId === input.playerId && row.turnNumber === input.turnNumber,
    );
    const lockedCount = match.submissions.filter(
      (row) => row.turnNumber === input.turnNumber && row.locked,
    ).length;
    if (existing) {
      if (existing.commandId === input.commandId && existing.locked && samePlanActions(existing.actions, input.actions)) {
        return {
          status: "DUPLICATE",
          bothLocked: lockedCount >= 2,
          stateRevision: match.summary.stateRevision,
          submission: structuredClone(existing),
        };
      }
      if (existing.commandId === input.commandId) {
        return { status: "REJECT", error: "COMMAND_ID_CONFLICT" };
      }
      return { status: "REJECT", error: "SUBMISSION_LOCKED" };
    }
    if (this.commandIdExists(input.commandId, true, false)) {
      return { status: "REJECT", error: "COMMAND_ID_CONFLICT" };
    }
    if (match.summary.status !== "PLANNING") {
      return { status: "REJECT", error: "MATCH_NOT_PLANNING", stateRevision: match.summary.stateRevision };
    }
    if (match.summary.currentTurn !== input.turnNumber) {
      return { status: "REJECT", error: "TURN_MISMATCH", stateRevision: match.summary.stateRevision };
    }
    if (match.summary.stateRevision !== input.expectedRevision) {
      return { status: "REJECT", error: "REVISION_CONFLICT", stateRevision: match.summary.stateRevision };
    }
    const deadline = match.summary.planningDeadline ? Date.parse(match.summary.planningDeadline) : NaN;
    if (Number.isFinite(deadline) && Date.parse(input.nowIso) >= deadline) {
      return { status: "REJECT", error: "DEADLINE_EXPIRED", stateRevision: match.summary.stateRevision };
    }
    const row: TurnSubmission = {
      matchId: input.matchId,
      playerId: input.playerId,
      turnNumber: input.turnNumber,
      actions: structuredClone(input.actions),
      locked: true,
      commandId: input.commandId,
      submittedAt: input.nowIso,
      lockedAt: input.nowIso,
    };
    match.submissions.push(row);
    match.summary.lastActivityAt = input.nowIso;
    const bothLocked =
      match.submissions.filter((candidate) => candidate.turnNumber === input.turnNumber && candidate.locked).length >= 2;
    return {
      status: "LOCKED",
      bothLocked,
      stateRevision: match.summary.stateRevision,
      submission: structuredClone(row),
    };
  }

  async claimResolution(input: ClaimResolutionStoreInput): Promise<ClaimResolutionStoreResult> {
    const match = this.matches.get(input.matchId);
    if (!match) return { status: "MATCH_NOT_FOUND" };
    const leaseUntil = input.nowMs + Math.max(1, input.leaseSeconds) * 1000;
    if (match.summary.status === "RESOLVING" && match.summary.stateRevision === input.expectedRevision) {
      if (
        match.resolutionOwner !== null &&
        match.resolutionOwner !== input.ownerToken &&
        match.resolutionLeaseExpiresAtMs !== null &&
        match.resolutionLeaseExpiresAtMs > input.nowMs
      ) {
        return { status: "BUSY", stateRevision: match.summary.stateRevision };
      }
      match.resolutionOwner = input.ownerToken;
      match.resolutionLeaseExpiresAtMs = leaseUntil;
      return {
        status: "CLAIMED",
        stateRevision: match.summary.stateRevision,
        turnNumber: match.summary.currentTurn,
        resumed: true,
      };
    }
    if (match.summary.stateRevision !== input.expectedRevision) {
      if (match.summary.stateRevision > input.expectedRevision) {
        return {
          status: "ALREADY_RESOLVED",
          stateRevision: match.summary.stateRevision,
          matchStatus: match.summary.status,
        };
      }
      return { status: "REVISION_CONFLICT", stateRevision: match.summary.stateRevision };
    }
    if (match.summary.status !== "PLANNING") {
      return {
        status: "NOT_READY",
        stateRevision: match.summary.stateRevision,
        matchStatus: match.summary.status,
      };
    }
    const lockedCount = match.submissions.filter(
      (row) => row.turnNumber === match.summary.currentTurn && row.locked,
    ).length;
    if (lockedCount < 2) {
      return {
        status: "NOT_READY",
        stateRevision: match.summary.stateRevision,
        matchStatus: match.summary.status,
      };
    }
    match.summary.status = "RESOLVING";
    match.resolutionOwner = input.ownerToken;
    match.resolutionLeaseExpiresAtMs = leaseUntil;
    return {
      status: "CLAIMED",
      stateRevision: match.summary.stateRevision,
      turnNumber: match.summary.currentTurn,
      resumed: false,
    };
  }

  async commitResolution(input: CommitResolutionStoreInput): Promise<CommitResolutionStoreResult> {
    const match = this.matches.get(input.matchId);
    if (!match) return { status: "MATCH_NOT_FOUND" };
    if (
      match.summary.status !== "RESOLVING" ||
      match.resolutionOwner !== input.ownerToken ||
      match.summary.stateRevision !== input.expectedRevision
    ) {
      return {
        status: "LOST_CLAIM",
        stateRevision: match.summary.stateRevision,
        matchStatus: match.summary.status,
      };
    }
    const newRevision = input.expectedRevision + 1;
    let sequence = match.events.length > 0 ? match.events[match.events.length - 1]!.sequence : 0;
    let fromSequence: number | null = null;
    for (const draft of input.events) {
      sequence += 1;
      if (fromSequence === null) fromSequence = sequence;
      match.events.push({
        matchId: input.matchId,
        sequence,
        turnNumber: draft.turnNumber,
        visibility: draft.visibility,
        stateRevision: newRevision,
        event: structuredClone(draft.event),
        createdAt: input.nowIso,
      });
    }
    const toSequence = fromSequence === null ? null : sequence;
    match.state = structuredClone(input.newState);
    if (input.result) match.result = structuredClone(input.result);
    match.summary.status = "PRESENTATION";
    match.summary.stateRevision = newRevision;
    match.summary.currentTurn = input.resolvedTurn;
    match.summary.planningDeadline = null;
    match.summary.presentationDeadline = input.presentationDeadline;
    match.summary.lastActivityAt = input.nowIso;
    match.resolutionRange =
      fromSequence !== null && toSequence !== null
        ? { turnNumber: input.resolvedTurn, fromSequence, toSequence }
        : null;
    match.resolutionOwner = null;
    match.resolutionLeaseExpiresAtMs = null;
    return { status: "COMMITTED", stateRevision: newRevision, fromSequence, toSequence };
  }

  async ackPresentation(input: AckPresentationStoreInput): Promise<AckPresentationStoreResult> {
    const match = this.matches.get(input.matchId);
    if (!match) return { status: "REJECT", error: "MATCH_NOT_FOUND" };
    if (!match.seats.some((seat) => seat.playerId === input.playerId)) {
      return { status: "REJECT", error: "NOT_A_PARTICIPANT" };
    }
    const existing = match.acks.find(
      (ack) => ack.playerId === input.playerId && ack.revision === input.revision,
    );
    if (existing) {
      if (existing.commandId !== input.commandId) {
        return { status: "REJECT", error: "COMMAND_ID_CONFLICT" };
      }
      if (match.summary.status === "PRESENTATION" && match.summary.stateRevision === input.revision) {
        return {
          status: "WAITING",
          duplicate: true,
          stateRevision: match.summary.stateRevision,
          acknowledgedRevision: input.revision,
        };
      }
      if (match.summary.status === "PLANNING") {
        return {
          status: "PLANNING",
          duplicate: true,
          stateRevision: match.summary.stateRevision,
          currentTurn: match.summary.currentTurn,
          planningDeadline: match.summary.planningDeadline ?? input.planningDeadline,
        };
      }
      if (match.summary.status === "COMPLETED") {
        return {
          status: "COMPLETED",
          duplicate: true,
          stateRevision: match.summary.stateRevision,
          currentTurn: match.summary.currentTurn,
          completedAt: match.summary.completedAt ?? input.nowIso,
          winnerSide: match.summary.winnerSide ?? "DRAW",
          winnerPlayerId: match.summary.winnerPlayerId,
          resultReason: match.summary.resultReason ?? "LANES",
        };
      }
      return { status: "REJECT", error: "MATCH_NOT_PRESENTING", stateRevision: match.summary.stateRevision };
    }
    if (this.commandIdExists(input.commandId, false, true)) {
      return { status: "REJECT", error: "COMMAND_ID_CONFLICT" };
    }
    if (match.summary.status !== "PRESENTATION") {
      return {
        status: "REJECT",
        error: "MATCH_NOT_PRESENTING",
        stateRevision: match.summary.stateRevision,
      };
    }
    if (match.summary.stateRevision !== input.revision) {
      return { status: "REJECT", error: "REVISION_CONFLICT", stateRevision: match.summary.stateRevision };
    }
    match.acks.push({
      playerId: input.playerId,
      revision: input.revision,
      commandId: input.commandId,
      ackedAt: input.nowIso,
    });
    const seat = match.seats.find((candidate) => candidate.playerId === input.playerId);
    if (seat) {
      seat.acknowledgedRevision = Math.max(seat.acknowledgedRevision, input.revision);
      seat.lastSeenAt = input.nowIso;
    }
    const ackCount = match.acks.filter((ack) => ack.revision === input.revision).length;
    if (ackCount < 2) {
      return {
        status: "WAITING",
        duplicate: false,
        stateRevision: match.summary.stateRevision,
        acknowledgedRevision: input.revision,
      };
    }
    const newRevision = match.summary.stateRevision + 1;
    if (match.result) {
      const winner = match.result.winner;
      const winnerPlayerId =
        winner === "DRAW"
          ? null
          : match.seats.find((candidate) => candidate.faction === winner)?.playerId ?? null;
      match.summary.status = "COMPLETED";
      match.summary.stateRevision = newRevision;
      match.summary.completedAt = input.nowIso;
      match.summary.winnerSide = winner;
      match.summary.winnerPlayerId = winnerPlayerId;
      match.summary.resultReason = match.result.reason;
      match.summary.planningDeadline = null;
      match.summary.presentationDeadline = null;
      match.summary.lastActivityAt = input.nowIso;
      for (const candidate of match.seats) candidate.participationStatus = "COMPLETED";
      return {
        status: "COMPLETED",
        duplicate: false,
        stateRevision: newRevision,
        currentTurn: match.summary.currentTurn,
        completedAt: input.nowIso,
        winnerSide: winner,
        winnerPlayerId,
        resultReason: match.result.reason,
      };
    }
    const nextTurn = match.state.turn;
    match.summary.status = "PLANNING";
    match.summary.stateRevision = newRevision;
    match.summary.currentTurn = nextTurn;
    match.summary.planningDeadline = input.planningDeadline;
    match.summary.presentationDeadline = null;
    match.summary.lastActivityAt = input.nowIso;
    match.resolutionRange = null;
    return {
      status: "PLANNING",
      duplicate: false,
      stateRevision: newRevision,
      currentTurn: nextTurn,
      planningDeadline: input.planningDeadline,
    };
  }

  async completeConcession(input: CompleteConcessionStoreInput): Promise<CompleteConcessionStoreResult> {
    const match = this.matches.get(input.matchId);
    if (!match) return { status: "MATCH_NOT_FOUND" };
    const seat = match.seats.find((candidate) => candidate.playerId === input.playerId);
    if (!seat) return { status: "REJECT", error: "NOT_A_PARTICIPANT" };
    if (match.summary.status === "COMPLETED") {
      if (
        match.summary.resultReason === "CONCESSION" &&
        match.concessionCommandId === input.commandId &&
        match.concessionSide === seat.faction
      ) {
        return { status: "DUPLICATE", stateRevision: match.summary.stateRevision };
      }
      return {
        status: "REJECT",
        error: "MATCH_ALREADY_FINISHED",
        stateRevision: match.summary.stateRevision,
      };
    }
    if (match.summary.status === "ABANDONED") {
      return {
        status: "REJECT",
        error: "MATCH_ALREADY_FINISHED",
        stateRevision: match.summary.stateRevision,
      };
    }
    if (match.summary.status === "RESOLVING") {
      return {
        status: "REJECT",
        error: "REVISION_CONFLICT",
        stateRevision: match.summary.stateRevision,
      };
    }
    if (match.summary.status !== "PLANNING" && match.summary.status !== "PRESENTATION") {
      return {
        status: "REJECT",
        error: "MATCH_NOT_PLANNING",
        stateRevision: match.summary.stateRevision,
      };
    }
    if (match.summary.stateRevision !== input.expectedRevision) {
      return {
        status: "REJECT",
        error: "REVISION_CONFLICT",
        stateRevision: match.summary.stateRevision,
      };
    }
    if (this.commandIdExists(input.commandId, true, true)) {
      return { status: "REJECT", error: "COMMAND_ID_CONFLICT" };
    }
    const newRevision = input.expectedRevision + 1;
    let sequence = match.events.length > 0 ? match.events[match.events.length - 1]!.sequence : 0;
    let fromSequence: number | null = null;
    for (const draft of input.events) {
      sequence += 1;
      if (fromSequence === null) fromSequence = sequence;
      match.events.push({
        matchId: input.matchId,
        sequence,
        turnNumber: draft.turnNumber,
        visibility: draft.visibility,
        stateRevision: newRevision,
        event: structuredClone(draft.event),
        createdAt: input.nowIso,
      });
    }
    const toSequence = fromSequence === null ? null : sequence;
    match.state = structuredClone(input.newState);
    match.result = structuredClone(input.result);
    const winner = input.result.winner;
    const winnerPlayerId =
      winner === "DRAW"
        ? null
        : match.seats.find((candidate) => candidate.faction === winner)?.playerId ?? null;
    match.summary.status = "COMPLETED";
    match.summary.stateRevision = newRevision;
    match.summary.completedAt = input.nowIso;
    match.summary.winnerSide = winner;
    match.summary.winnerPlayerId = winnerPlayerId;
    match.summary.resultReason = input.result.reason;
    match.summary.planningDeadline = null;
    match.summary.presentationDeadline = null;
    match.summary.lastActivityAt = input.nowIso;
    match.concessionCommandId = input.commandId;
    match.concessionSide = seat.faction;
    match.resolutionOwner = null;
    match.resolutionLeaseExpiresAtMs = null;
    match.resolutionRange =
      fromSequence !== null && toSequence !== null
        ? { turnNumber: input.newState.turn, fromSequence, toSequence }
        : null;
    for (const candidate of match.seats) {
      candidate.participationStatus = "COMPLETED";
      candidate.lastSeenAt = input.nowIso;
    }
    return { status: "COMMITTED", stateRevision: newRevision, fromSequence, toSequence };
  }

  async fetchEvents(input: FetchEventsStoreInput): Promise<FetchEventsStoreResult> {
    const match = this.requireParticipant(input.matchId, input.actorId);
    if (!match) return { status: "NOT_A_PARTICIPANT" };
    const seat = match.seats.find((candidate) => candidate.playerId === input.actorId)!;
    const sorted = match.events.slice().sort((a, b) => a.sequence - b.sequence);
    const visible = sorted.filter(
      (event) =>
        event.sequence > input.afterSequence &&
        (event.visibility === "PUBLIC" || event.visibility === seat.faction),
    );
    const hasMore = visible.length > input.limit;
    const events = visible.slice(0, input.limit).map((event) => structuredClone(event));
    return {
      status: "OK",
      events,
      latestSequence: sorted.length > 0 ? sorted[sorted.length - 1]!.sequence : 0,
      earliestAvailableSequence: sorted.length > 0 ? sorted[0]!.sequence : null,
      hasMore,
    };
  }

  async publishSignal(matchId: string, message: ServerSyncMessage): Promise<void> {
    this.publishedSignals.push({ matchId, message: structuredClone(message) });
  }
}
