/**
 * Phase 9C authoritative combat runtime.
 *
 * Pure TypeScript wrapper around the existing deterministic Combat V3.1 engine.
 * It never reimplements rules: initialization calls `createMatch` + `START_MATCH`,
 * turn resolution queues committed plans through `applyCommand` and drains
 * `resolveNext`, and concession calls `applyCommand(CONCEDE)`. No database,
 * network, DOM, React or Vite APIs are used here, so the same bundle can run
 * in the browser test harness and in Supabase Edge Functions.
 */
import { applyCommand, resolveNext } from "../../engine/gameEngine";
import { createMatch } from "../../engine/gameState";
import { SIDES } from "../../engine/helpers";
import type { GameEvent, MatchState, PlannedPlay, Side } from "../../engine/types";
import { resolveTurnPlayback } from "../../store/combatPlayback";
import { eventVisibility } from "../projection";
import type {
  EventVisibility,
  MatchId,
  OnlineGameplayEvent,
  OnlineMatchPlayer,
  OnlineMatchResult,
} from "../protocol";

/** One compact engine event ready for the `match_events` table. */
export interface StoredEventDraft {
  turnNumber: number;
  visibility: EventVisibility;
  eventType: GameEvent["type"];
  event: GameEvent;
}

/** Server-only seed generation using Web Crypto (Node 22 and Deno compatible). */
export function generateServerSeed(cryptoApi: Crypto | undefined = globalThis.crypto): number {
  if (!cryptoApi || typeof cryptoApi.getRandomValues !== "function") {
    throw new Error("Secure randomness is unavailable; cannot generate a server seed");
  }
  const words = new Uint32Array(1);
  cryptoApi.getRandomValues(words);
  return words[0]! >>> 0;
}

export interface InitializeAuthoritativeMatchInput {
  guardianDeck: readonly string[];
  shadowDeck: readonly string[];
  /** Server-generated uint32. Never accepted from a client payload. */
  seed: number;
}

export interface InitializedAuthoritativeMatch {
  state: MatchState;
  events: GameEvent[];
}

/**
 * Creates a frozen Combat V3.1 match from validated deck snapshots and a
 * server-generated seed, then starts turn 1 (reveal, Energy, opening draw).
 */
export function initializeAuthoritativeMatch(
  input: InitializeAuthoritativeMatchInput,
): InitializedAuthoritativeMatch {
  if (!Number.isInteger(input.seed) || input.seed < 0 || input.seed > 0xffffffff) {
    throw new RangeError("seed must be a uint32");
  }
  const created = createMatch(
    {
      rules: "V3",
      guardianDeck: [...input.guardianDeck],
      shadowDeck: [...input.shadowDeck],
    },
    input.seed,
  );
  const started = applyCommand(created, { type: "START_MATCH" });
  if (started.error) throw new Error(`Authoritative match start failed: ${started.error}`);
  return { state: started.state, events: started.events };
}

export interface ResolveAuthoritativeTurnInput {
  /** Authoritative state loaded from `match_private_state` (phase PLAN). */
  state: MatchState;
  guardianActions: readonly PlannedPlay[];
  shadowActions: readonly PlannedPlay[];
  /** Only Phase 9D room matches persist seat-specific cinematic playback. */
  includePlayback?: boolean;
}

export interface ResolvedAuthoritativeTurn {
  state: MatchState;
  events: GameEvent[];
  finished: boolean;
}

/**
 * Applies both locked plans simultaneously through the shared engine and drains
 * resolution until the next planning window or match completion.
 *
 * Command order is fixed (GUARDIAN then SHADOW) so the stored event stream is
 * deterministic and identical to an offline replay using the same seed/plans.
 * In Combat V3 both plans are frozen first and only then transferred together,
 * matching the engine's simultaneous lock semantics.
 */
export function resolveAuthoritativeTurn(
  input: ResolveAuthoritativeTurnInput,
): ResolvedAuthoritativeTurn {
  let state = input.state;
  if (state.phase !== "PLAN") {
    throw new Error(`Cannot resolve turn from phase ${state.phase}`);
  }
  const actions: Record<Side, readonly PlannedPlay[]> = {
    GUARDIAN: input.guardianActions,
    SHADOW: input.shadowActions,
  };
  const events: GameEvent[] = [];

  for (const side of SIDES) {
    for (const play of actions[side]) {
      const queued = applyCommand(state, {
        type: "QUEUE_PLAY",
        side,
        cardInstanceId: play.cardInstanceId,
        lane: play.lane,
      });
      if (queued.error) throw new Error(`Authoritative plan rejected (${side}): ${queued.error}`);
      state = queued.state;
      events.push(...queued.events);
    }
  }

  for (const side of SIDES) {
    const locked = applyCommand(state, { type: "LOCK_PLAN", side });
    if (locked.error) throw new Error(`Authoritative lock failed (${side}): ${locked.error}`);
    state = locked.state;
    events.push(...locked.events);
  }
  if (state.phase !== "RESOLVE") {
    throw new Error(`Both plans locked but state entered ${state.phase} instead of RESOLVE`);
  }

  if (input.includePlayback) {
    const guardian = resolveTurnPlayback(state, "GUARDIAN", true);
    const shadow = resolveTurnPlayback(state, "SHADOW", true);
    // These transport records are private to a seat. Each frame contains the
    // same redacted PlayerView used offline, never the engine's MatchState.
    const playback = SIDES.map((side, index): GameEvent => ({
      id: -(state.turn * 2 + index), turn: state.turn, type: "ONLINE_PLAYBACK",
      privateTo: side, message: "",
      data: { frames: side === "GUARDIAN" ? guardian.frames : shadow.frames },
    }));
    return {
      state: guardian.state,
      events: [...events, ...guardian.events, ...playback],
      finished: guardian.state.phase === "FINISHED",
    };
  }

  let guard = 0;
  while (state.phase === "RESOLVE") {
    if (guard++ > 5000) throw new Error("Turn resolution exceeded the safety step limit");
    const step = resolveNext(state);
    state = step.state;
    events.push(...step.events);
  }
  return { state, events, finished: state.phase === "FINISHED" };
}

export interface ConcededAuthoritativeMatch {
  state: MatchState;
  events: GameEvent[];
}

/** Applies the engine's CONCEDE command for the given seat side. */
export function concedeAuthoritativeMatch(state: MatchState, side: Side): ConcededAuthoritativeMatch {
  if (state.phase === "FINISHED") throw new Error("Match is already finished");
  const result = applyCommand(state, { type: "CONCEDE", side });
  if (result.error) throw new Error(`Authoritative concession failed: ${result.error}`);
  return { state: result.state, events: result.events };
}

/** Builds the server-recorded result from the engine's final state. */
export function buildOnlineMatchResult(input: {
  matchId: MatchId;
  state: MatchState;
  seats: readonly Pick<OnlineMatchPlayer, "playerId" | "faction">[];
  completedAt: string;
}): OnlineMatchResult | null {
  const result = input.state.result;
  if (!result) return null;
  const winner = result.winner;
  const winnerSeat =
    winner === "DRAW" ? undefined : input.seats.find((seat) => seat.faction === winner);
  return {
    matchId: input.matchId,
    winnerSide: winner,
    winnerPlayerId: winnerSeat?.playerId ?? null,
    reason: result.reason,
    concededBy: result.concededBy ?? null,
    result: structuredClone(result),
    completedAt: input.completedAt,
  };
}

/** Visibility-tags fresh engine events for persistence. Sequences are assigned by storage. */
export function toStoredEventDrafts(events: readonly GameEvent[]): StoredEventDraft[] {
  return events.map((event) => ({
    turnNumber: event.turn,
    visibility: eventVisibility(event),
    eventType: event.type,
    event: structuredClone(event),
  }));
}

/** Maps stored drafts to sequenced transport rows (used by tests and response builders). */
export function draftsToOnlineEvents(
  matchId: MatchId,
  drafts: readonly StoredEventDraft[],
  options: { startSequence: number; stateRevision: number; createdAt: string },
): OnlineGameplayEvent[] {
  if (!Number.isSafeInteger(options.startSequence) || options.startSequence < 1) {
    throw new RangeError("startSequence must be a positive integer");
  }
  if (!Number.isSafeInteger(options.stateRevision) || options.stateRevision < 0) {
    throw new RangeError("stateRevision must be a non-negative integer");
  }
  return drafts.map((draft, index) => ({
    matchId,
    sequence: options.startSequence + index,
    turnNumber: draft.turnNumber,
    visibility: draft.visibility,
    stateRevision: options.stateRevision,
    event: structuredClone(draft.event),
    createdAt: options.createdAt,
  }));
}
