import type {
  CardInstance,
  HandCard,
  LaneIndex,
  LaneState,
  MatchConfig,
  MatchState,
  PlayerState,
  PlayerView,
  PublicLane,
  PublicLocation,
  PublicUnit,
  Side,
} from "./types";
import { SIDES, laneHpTotal, otherSide } from "./helpers";
import { coinFlip, sampleWithoutReplacement, shuffle } from "./rng";
import {
  ALL_LOCATION_IDS,
  CONTENT_VERSION,
  RULE_VERSION,
  getLocationDefinition,
} from "../data/index";
import { isValidDeck } from "../data/validate";
import { validateV3Deck } from "../data/combatV3";
import { usesV3, V3_RULE_VERSION } from "./v3Rules";

export function createMatch(config: MatchConfig, seed: number): MatchState {
  const v3 = config.rules === "V3";
  if (!(v3 ? validateV3Deck(config.guardianDeck, "GUARDIAN").ok : isValidDeck(config.guardianDeck))) {
    throw new Error("Invalid guardian deck: must contain 12 distinct valid card IDs");
  }
  if (!(v3 ? validateV3Deck(config.shadowDeck, "SHADOW").ok : isValidDeck(config.shadowDeck))) {
    throw new Error("Invalid shadow deck: must contain 12 distinct valid card IDs");
  }

  let rng = seed >>> 0;

  const gShuffle = shuffle(config.guardianDeck, rng);
  rng = gShuffle.state;
  const sShuffle = shuffle(config.shadowDeck, rng);
  rng = sShuffle.state;

  let initiative: Side;
  if (config.initialInitiative) {
    initiative = config.initialInitiative;
  } else {
    const cf = coinFlip(rng);
    rng = cf.state;
    initiative = cf.value ? "GUARDIAN" : "SHADOW";
  }

  let physical: string[];
  if (config.locationIds) {
    if (
      config.locationIds.length !== 3 ||
      new Set(config.locationIds).size !== 3 ||
      config.locationIds.some((id) => !ALL_LOCATION_IDS.includes(id))
    ) {
      throw new Error("locationIds must be 3 distinct valid location IDs");
    }
    physical = [...config.locationIds];
  } else {
    const sampled = sampleWithoutReplacement(ALL_LOCATION_IDS, 3, rng);
    rng = sampled.state;
    const laneAssign = shuffle(sampled.items, rng);
    rng = laneAssign.state;
    physical = laneAssign.items;
  }

  let revealOrder: [LaneIndex, LaneIndex, LaneIndex];
  if (config.revealOrder) {
    const ro = config.revealOrder;
    if (
      ro.length !== 3 ||
      new Set(ro).size !== 3 ||
      ro.some((n) => n !== 0 && n !== 1 && n !== 2)
    ) {
      throw new Error("revealOrder must be a permutation of [0, 1, 2]");
    }
    revealOrder = [ro[0], ro[1], ro[2]];
  } else {
    const ro = shuffle([0, 1, 2] as LaneIndex[], rng);
    rng = ro.state;
    revealOrder = ro.items as [LaneIndex, LaneIndex, LaneIndex];
  }

  let instanceSeq = 0;
  const makeHand = (definitionIds: string[]): HandCard[] =>
    definitionIds.map((definitionId) => ({
      instanceId: `c${instanceSeq++}`,
      definitionId,
    }));

  const guardianHand = makeHand(gShuffle.items.slice(0, 4));
  const guardianDeck = gShuffle.items.slice(4);
  const shadowHand = makeHand(sShuffle.items.slice(0, 4));
  const shadowDeck = sShuffle.items.slice(4);

  const makePlayer = (
    side: Side,
    hand: HandCard[],
    deck: string[],
  ): PlayerState => ({
    side,
    deck,
    hand,
    queue: [],
    pending: [],
    energy: 0,
    locked: false,
    nextTurnBonusEnergy: 0,
  });

  const lanes: LaneState[] = ([0, 1, 2] as LaneIndex[]).map((lane) => ({
    lane,
    location: {
      definitionId: physical[lane] as string,
      lane,
      revealed: false,
      revealTurn: 0,
      counters: { GUARDIAN: 0, SHADOW: 0 },
      flags: {},
    },
    units: {
      GUARDIAN: [null, null, null, null] as (CardInstance | null)[],
      SHADOW: [null, null, null, null] as (CardInstance | null)[],
    },
  }));

  return {
    seed: seed >>> 0,
    rngState: rng,
    contentVersion: CONTENT_VERSION,
    ruleVersion: v3 ? V3_RULE_VERSION : RULE_VERSION,
    turn: 1,
    phase: "REVEAL",
    initiative,
    players: {
      GUARDIAN: makePlayer("GUARDIAN", guardianHand, guardianDeck),
      SHADOW: makePlayer("SHADOW", shadowHand, shadowDeck),
    },
    lanes: lanes as [LaneState, LaneState, LaneState],
    revealOrder,
    removed: [],
    playHistory: [],
    nextDeploymentSequence: 1,
    nextInstanceSeq: instanceSeq,
    nextEventId: 1,
    resolveTurn: initiative,
    pendingEntries: [],
    combatResolved: false,
    result: null,
  };
}

export function toPublicUnit(unit: CardInstance): PublicUnit {
  return {
    instanceId: unit.instanceId,
    ...(unit.variantId && { variantId: unit.variantId }),
    ...(unit.combat && { combat: structuredClone(unit.combat) }),
    definitionId: unit.definitionId,
    owner: unit.owner,
    lane: unit.lane,
    slot: unit.slot,
    deploymentSequence: unit.deploymentSequence,
    deploymentTurn: unit.deploymentTurn,
    origin: unit.origin,
    attack: unit.attack,
    hp: unit.hp,
    maxHp: unit.maxHp,
    flags: { ...unit.flags },
    isToken: unit.definitionId === null,
  };
}

function toPublicLocation(loc: LaneState["location"]): PublicLocation {
  if (!loc.revealed) {
    return {
      definitionId: null,
      lane: loc.lane,
      revealed: false,
      revealTurn: 0,
      counters: { GUARDIAN: 0, SHADOW: 0 },
      flags: {},
    };
  }
  return {
    definitionId: loc.definitionId,
    lane: loc.lane,
    revealed: true,
    revealTurn: loc.revealTurn,
    counters: { ...loc.counters },
    flags: { ...loc.flags },
  };
}

/** Side-specific redacted projection. Never exposes opponent private data. */
export function getPlayerView(state: MatchState, side: Side): PlayerView {
  const opponent = otherSide(side);
  const own = state.players[side];
  const opp = state.players[opponent];

  const lanes: PublicLane[] = state.lanes.map((lane) => ({
    lane: lane.lane,
    location: toPublicLocation(lane.location),
    units: {
      GUARDIAN: lane.units.GUARDIAN.map((u) => (u ? toPublicUnit(u) : null)),
      SHADOW: lane.units.SHADOW.map((u) => (u ? toPublicUnit(u) : null)),
    },
    scores: {
      GUARDIAN: laneHpTotal(state, "GUARDIAN", lane.lane),
      SHADOW: laneHpTotal(state, "SHADOW", lane.lane),
    },
  })) as [PublicLane, PublicLane, PublicLane];

  return {
    ...(usesV3(state) && { rules: "V3" as const }),
    side,
    turn: state.turn,
    phase: state.phase,
    initiative: state.initiative,
    energy: { GUARDIAN: state.players.GUARDIAN.energy, SHADOW: state.players.SHADOW.energy },
    hand: own.hand.map((h) => ({ ...h })),
    deckCount: { GUARDIAN: state.players.GUARDIAN.deck.length, SHADOW: state.players.SHADOW.deck.length },
    handCount: { GUARDIAN: state.players.GUARDIAN.hand.length, SHADOW: state.players.SHADOW.hand.length },
    pendingCount: {
      GUARDIAN: state.players.GUARDIAN.pending.length,
      SHADOW: state.players.SHADOW.pending.length,
    },
    ownQueue: own.locked && (!usesV3(state) || state.phase !== "PLAN")
      ? own.pending.map((p) => ({ cardInstanceId: p.cardInstanceId, lane: p.lane }))
      : own.queue.map((q) => ({ ...q })),
    locked: { GUARDIAN: state.players.GUARDIAN.locked, SHADOW: state.players.SHADOW.locked },
    lanes: lanes as [PublicLane, PublicLane, PublicLane],
    playHistory: state.playHistory.map((h) => ({ ...h })),
    result: state.result,
  };
}

/** Redact events that are private to the opponent. */
export function getEventsForSide(
  events: readonly import("./types").GameEvent[],
  side: Side,
): import("./types").GameEvent[] {
  return events
    .filter((e) => !e.privateTo || e.privateTo === side)
    .map((e) => {
      if (e.privateTo === side) return e;
      return e;
    });
}

/** Human-readable location name for a revealed location (for UI/tests). */
export function revealedLocationName(state: MatchState, lane: LaneIndex): string | null {
  const loc = state.lanes[lane].location;
  if (!loc.revealed) return null;
  return getLocationDefinition(loc.definitionId)?.name ?? null;
}

export { SIDES };
