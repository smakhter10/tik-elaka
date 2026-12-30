/**
 * Visibility projections for multiplayer.
 * Reuses the engine's redacted `getPlayerView` and respects engine event privacy.
 */
import { getPlayerView } from "../engine/gameState";
import { otherSide } from "../engine/helpers";
import type { GameEvent, MatchState, PlannedPlay, Side } from "../engine/types";
import { isValidRevision } from "./helpers";
import type {
  EventVisibility,
  IsoTimestamp,
  OnlineGameplayEvent,
  OnlineMatchPlayer,
  OnlineMatchSummary,
  OnlineOpponent,
  OpponentIdentity,
  PlayerVisibleMatchState,
  PresentationWindow,
} from "./protocol";

/** Maps an engine event to its database/event visibility. Private events stay side-only. */
export function eventVisibility(event: Pick<GameEvent, "privateTo">): EventVisibility {
  return event.privateTo ?? "PUBLIC";
}

export interface StoredEventOptions {
  /** Sequence number for the first event; later events increment by one. */
  startSequence: number;
  stateRevision: number;
  createdAt: IsoTimestamp;
}

/** Maps freshly resolved engine events to visibility-tagged match_events rows. */
export function toOnlineGameplayEvents(
  matchId: string,
  events: readonly GameEvent[],
  options: StoredEventOptions,
): OnlineGameplayEvent[] {
  if (!Number.isSafeInteger(options.startSequence) || options.startSequence < 1) {
    throw new RangeError("startSequence must be a positive integer");
  }
  if (!isValidRevision(options.stateRevision)) {
    throw new RangeError("stateRevision must be a non-negative integer");
  }
  return events.map((event, index) => ({
    matchId,
    sequence: options.startSequence + index,
    turnNumber: event.turn,
    visibility: eventVisibility(event),
    stateRevision: options.stateRevision,
    event: structuredClone(event),
    createdAt: options.createdAt,
  }));
}

/** Returns only the events a side is allowed to receive (public + its own private events). */
export function visibleEventsForSide(
  events: readonly OnlineGameplayEvent[],
  side: Side,
): OnlineGameplayEvent[] {
  return events.filter((row) => row.visibility === "PUBLIC" || row.visibility === side);
}

export interface PlayerVisibleProjectionInput {
  match: OnlineMatchSummary;
  viewerId: string;
  /** Seats without their private deck snapshots. */
  seats: readonly OnlineMatchPlayer[];
  /** Public identity records keyed by user/player id. */
  identities: Readonly<Record<string, OpponentIdentity>>;
  state: MatchState;
  serverTime: IsoTimestamp;
  latestEventSequence: number;
  presentationRange?: { turnNumber: number; fromSequence: number; toSequence: number } | null;
  /**
   * Authoritative locked submissions for the active planning window, keyed by side.
   * Present only while the match is PLANNING; lets the server project lock status
   * and the viewer's own submitted plan without mutating the engine state before
   * resolution. Opponent action content is never placed in the viewer's view.
   */
  planningSubmissions?: Partial<Record<Side, readonly PlannedPlay[]>>;
}

/**
 * Builds the complete payload a single player may receive for a match.
 * Opponent hands, queues, deck orders, seed, RNG state and concealed locations
 * are excluded by the engine's `getPlayerView`; the private deck snapshot never enters this type.
 */
export function buildPlayerVisibleMatchState(
  input: PlayerVisibleProjectionInput,
): PlayerVisibleMatchState {
  const viewer = input.seats.find((seat) => seat.playerId === input.viewerId);
  if (!viewer) throw new Error("Viewer is not a seated participant in this match");

  const opponentSeat = input.seats.find((seat) => seat.playerId !== input.viewerId) ?? null;
  let opponent: OnlineOpponent | null = null;
  if (opponentSeat) {
    const identity = input.identities[opponentSeat.playerId];
    if (!identity) throw new Error("Missing public identity for opponent");
    opponent = {
      userId: identity.userId,
      username: identity.username,
      displayName: identity.displayName,
      avatarAssetId: identity.avatarAssetId,
      faction: opponentSeat.faction,
      participationStatus: opponentSeat.participationStatus,
      ...(input.match.timed ? { lastSeenAt: opponentSeat.lastSeenAt } : {}),
    };
  }

  const view = getPlayerView(input.state, viewer.faction);
  const opponentSide = otherSide(viewer.faction);
  const planningOpen = input.match.status === "PLANNING";

  // Authoritative submissions live outside the engine state until resolution, so
  // during PLANNING the server overlays lock flags and the viewer's own plan.
  const locked: Record<Side, boolean> = input.planningSubmissions
    ? {
        GUARDIAN: input.planningSubmissions.GUARDIAN !== undefined,
        SHADOW: input.planningSubmissions.SHADOW !== undefined,
      }
    : { ...view.locked };
  const ownSubmittedActions = input.planningSubmissions?.[viewer.faction];
  const ownQueue = ownSubmittedActions
    ? ownSubmittedActions.map((play) => ({ cardInstanceId: play.cardInstanceId, lane: play.lane }))
    : view.ownQueue;
  const projectedView = { ...view, locked, ownQueue };

  let presentation: PresentationWindow | null = null;
  if (input.match.status === "PRESENTATION" && input.presentationRange) {
    presentation = {
      revision: input.match.stateRevision,
      turnNumber: input.presentationRange.turnNumber,
      fromSequence: input.presentationRange.fromSequence,
      toSequence: input.presentationRange.toSequence,
      acknowledged: viewer.acknowledgedRevision >= input.match.stateRevision,
      deadline: input.match.presentationDeadline,
    };
  }

  return {
    match: input.match,
    viewer: { ...viewer },
    opponent,
    view: projectedView,
    planning: {
      turnNumber: input.state.turn,
      deadline: planningOpen ? input.match.planningDeadline : null,
      submitted: planningOpen && locked[viewer.faction],
      opponentSubmitted: planningOpen && opponentSeat !== null && locked[opponentSide],
    },
    presentation,
    latestEventSequence: input.latestEventSequence,
    serverTime: input.serverTime,
  };
}
