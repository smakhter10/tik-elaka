import { createMatch } from "../src/engine/gameState";
import { applyCommand, resolveNext } from "../src/engine/gameEngine";
import { nextInstanceId, firstFreeSlot } from "../src/engine/helpers";
import { STARTER_DECK, CHARACTER_BY_ID } from "../src/data/index";
import type {
  CardInstance,
  GameEvent,
  HandCard,
  LaneIndex,
  MatchState,
  Side,
} from "../src/engine/types";

export interface BaseStateOptions {
  locations?: [string, string, string];
  revealOrder?: [LaneIndex, LaneIndex, LaneIndex];
  initiative?: Side;
  seed?: number;
  revealAll?: boolean;
}

/** A started match (turn 1, PLAN phase, lane 0 revealed) with fixed locations. */
export function baseState(opts: BaseStateOptions = {}): MatchState {
  const state = createMatch(
    {
      guardianDeck: STARTER_DECK,
      shadowDeck: STARTER_DECK,
      locationIds: opts.locations ?? ["TE-L01", "TE-L02", "TE-L03"],
      revealOrder: opts.revealOrder ?? [0, 1, 2],
      initialInitiative: opts.initiative ?? "GUARDIAN",
    },
    opts.seed ?? 1,
  );
  const started = applyCommand(state, { type: "START_MATCH" }).state;
  if (opts.revealAll) {
    for (const lane of started.lanes) {
      lane.location.revealed = true;
      if (lane.location.revealTurn === 0) lane.location.revealTurn = started.turn;
    }
  }
  return started;
}

/** Place a unit directly on the board (no entry trigger) for test setup. */
export function addUnit(
  state: MatchState,
  side: Side,
  lane: LaneIndex,
  cardId: string,
  overrides: Partial<CardInstance> = {},
): CardInstance {
  const def = CHARACTER_BY_ID[cardId];
  if (!def) throw new Error(`Unknown card ${cardId}`);
  const laneState = state.lanes[lane];
  const slot = overrides.slot ?? firstFreeSlot(laneState, side);
  if (slot < 0) throw new Error("No free slot");
  const unit: CardInstance = {
    instanceId: `t${state.nextInstanceSeq++}`,
    definitionId: cardId,
    owner: side,
    lane,
    slot,
    deploymentSequence: state.nextDeploymentSequence++,
    // Directly-added test units represent older, pre-existing board occupants
    // unless a test overrides deploymentTurn/origin for combat eligibility.
    deploymentTurn: state.turn - 1,
    origin: "HAND",
    attack: def.attack,
    hp: def.hp,
    maxHp: def.hp,
    flags: {},
    ...overrides,
  };
  laneState.units[side][slot] = unit;
  return unit;
}

export function addToken(
  state: MatchState,
  side: Side,
  lane: LaneIndex,
  overrides: Partial<CardInstance> = {},
): CardInstance {
  return addUnit(state, side, lane, "TE-001", {
    definitionId: null,
    // Combat V2 §3: blank Echo tokens are 0 Attack / 1 HP.
    attack: 0,
    hp: 1,
    maxHp: 1,
    origin: "SUMMON",
    ...overrides,
  });
}

export function setHand(state: MatchState, side: Side, cardIds: string[]): HandCard[] {
  const hand: HandCard[] = cardIds.map((definitionId) => ({
    instanceId: nextInstanceId(state),
    definitionId,
  }));
  state.players[side].hand = hand;
  return hand;
}

export interface PlaySpec {
  cardId: string;
  lane: LaneIndex;
}

export interface PlayOutcome {
  state: MatchState;
  events: GameEvent[];
}

/**
 * Queue, lock and resolve a set of cards for one side through the real
 * engine command/validation path. Stops once all pending plays resolve
 * (does not run end-of-turn/advance).
 */
export function playCards(
  state: MatchState,
  side: Side,
  plays: PlaySpec[],
  opts: { energy?: number; resolveCombat?: boolean } = {},
): PlayOutcome {
  let s = structuredClone(state);
  const events: GameEvent[] = [];
  const player = s.players[side];
  const totalCost = plays.reduce(
    (sum, p) => sum + (CHARACTER_BY_ID[p.cardId]?.energy ?? 0),
    0,
  );
  player.energy = opts.energy ?? Math.max(player.energy, totalCost + 6);
  player.locked = false;
  player.queue = [];
  const hand = setHand(s, side, plays.map((p) => p.cardId));
  s.phase = "PLAN";

  plays.forEach((p, i) => {
    const res = applyCommand(s, {
      type: "QUEUE_PLAY",
      side,
      cardInstanceId: hand[i]!.instanceId,
      lane: p.lane,
    });
    if (res.error) throw new Error(`QUEUE_PLAY failed: ${res.error}`);
    s = res.state;
    events.push(...res.events);
  });

  const lock = applyCommand(s, { type: "LOCK_PLAN", side });
  if (lock.error) throw new Error(`LOCK_PLAN failed: ${lock.error}`);
  s = lock.state;
  events.push(...lock.events);

  const other: Side = side === "GUARDIAN" ? "SHADOW" : "GUARDIAN";
  if (!s.players[other].locked) {
    const pass = applyCommand(s, { type: "PASS", side: other });
    if (pass.error) throw new Error(`PASS failed: ${pass.error}`);
    s = pass.state;
    events.push(...pass.events);
  }

  const resolved = resolvePending(s);
  s = resolved.state;
  events.push(...resolved.events);
  if (opts.resolveCombat) {
    const combat = resolveCombatStep(s);
    s = combat.state;
    events.push(...combat.events);
  }
  return { state: s, events };
}

/**
 * Resolve deployments and entry/post-play steps without ending the turn.
 * Stops before automatic combat so entry-ability unit tests can inspect the
 * post-entry board; use `resolveCombatStep` or `resolveTurn` for combat.
 */
export function resolvePending(state: MatchState): PlayOutcome {
  let s = state;
  const events: GameEvent[] = [];
  let guard = 0;
  while (
    s.phase === "RESOLVE" &&
    (s.players.GUARDIAN.pending.length > 0 ||
      s.players.SHADOW.pending.length > 0 ||
      s.pendingEntries.length > 0)
  ) {
    const res = resolveNext(s);
    s = res.state;
    events.push(...res.events);
    guard++;
    if (guard > 100) throw new Error("resolvePending loop guard");
  }
  return { state: s, events };
}

/** Run the automatic basic-combat step for the current turn, if not yet run. */
export function resolveCombatStep(state: MatchState): PlayOutcome {
  let s = state;
  const events: GameEvent[] = [];
  let guard = 0;
  while (s.phase === "RESOLVE" && !s.combatResolved) {
    const res = resolveNext(s);
    s = res.state;
    events.push(...res.events);
    guard++;
    if (guard > 10) throw new Error("resolveCombatStep loop guard");
  }
  return { state: s, events };
}

/** Resolve the current turn fully (all plays + end-of-turn + advance). */
export function resolveTurn(state: MatchState): PlayOutcome {
  let s = state;
  const events: GameEvent[] = [];
  let guard = 0;
  while (s.phase === "RESOLVE") {
    const res = resolveNext(s);
    s = res.state;
    events.push(...res.events);
    guard++;
    if (guard > 200) throw new Error("resolveTurn loop guard");
  }
  return { state: s, events };
}

export function unitAt(state: MatchState, side: Side, lane: LaneIndex): CardInstance[] {
  return state.lanes[lane].units[side].filter((u): u is CardInstance => u !== null);
}

/** Neutral trio for character tests: no in-play effects (final-only / end-of-turn heal only). */
export const NEUTRAL_LOCATIONS: [string, string, string] = ["TE-L02", "TE-L07", "TE-L01"];

/** Force the current turn to end immediately (no pending plays), running EOT + advance. */
export function forceEndTurn(state: MatchState): PlayOutcome {
  const s = structuredClone(state);
  s.phase = "RESOLVE";
  s.players.GUARDIAN.locked = true;
  s.players.SHADOW.locked = true;
  s.players.GUARDIAN.pending = [];
  s.players.SHADOW.pending = [];
  s.pendingEntries = [];
  // Forced end-of-turn helper: skip basic combat (tests cover it separately).
  s.combatResolved = true;
  s.resolveTurn = s.initiative;
  return resolveTurn(s);
}

/** Pass both sides' plans and resolve the full turn. */
export function passTurn(state: MatchState): PlayOutcome {
  let s = structuredClone(state);
  const events: GameEvent[] = [];
  for (const side of ["GUARDIAN", "SHADOW"] as const) {
    const res = applyCommand(s, { type: "PASS", side });
    if (res.error) throw new Error(`PASS failed: ${res.error}`);
    s = res.state;
    events.push(...res.events);
  }
  const resolved = resolveTurn(s);
  return { state: resolved.state, events: [...events, ...resolved.events] };
}

/** A planned play for `commitBoth`. */
export interface SidePlaySpec {
  cardId: string;
  lane: LaneIndex;
}

/**
 * Queue, lock and resolve both sides' plans through the real command path.
 * By default runs through placements, entry/post-play steps and automatic
 * combat (stopping before end-of-turn / advance, once `combatResolved` is true).
 * `stopAfter` lets tests stop earlier: "placements" (before any entry) or
 * "entries" (after entries, before combat).
 */
export function commitBoth(
  state: MatchState,
  guardianPlays: SidePlaySpec[],
  shadowPlays: SidePlaySpec[],
  opts: { stopAfter?: "placements" | "entries" } = {},
): PlayOutcome {
  let s = structuredClone(state);
  const events: GameEvent[] = [];
  s.phase = "PLAN";
  for (const side of ["GUARDIAN", "SHADOW"] as const) {
    const plays = side === "GUARDIAN" ? guardianPlays : shadowPlays;
    const player = s.players[side];
    const totalCost = plays.reduce(
      (sum, p) => sum + (CHARACTER_BY_ID[p.cardId]?.energy ?? 0),
      0,
    );
    player.energy = Math.max(player.energy, totalCost + 6);
    player.locked = false;
    player.queue = [];
    const hand = setHand(s, side, plays.map((p) => p.cardId));
    plays.forEach((p, i) => {
      const res = applyCommand(s, {
        type: "QUEUE_PLAY",
        side,
        cardInstanceId: hand[i]!.instanceId,
        lane: p.lane,
      });
      if (res.error) throw new Error(`QUEUE_PLAY failed: ${res.error}`);
      s = res.state;
      events.push(...res.events);
    });
    const lock = applyCommand(s, { type: "LOCK_PLAN", side });
    if (lock.error) throw new Error(`LOCK_PLAN failed: ${lock.error}`);
    s = lock.state;
    events.push(...lock.events);
  }

  let guard = 0;
  while (s.phase === "RESOLVE" && !s.combatResolved) {
    const res = resolveNext(s);
    s = res.state;
    events.push(...res.events);
    guard++;
    if (guard > 100) throw new Error("commitBoth loop guard");
    const placementsRemain =
      s.players.GUARDIAN.pending.length > 0 || s.players.SHADOW.pending.length > 0;
    if (opts.stopAfter === "placements" && !placementsRemain) break;
    if (opts.stopAfter === "entries" && !placementsRemain && s.pendingEntries.length === 0) {
      break;
    }
  }
  return { state: s, events };
}

export function eventsOfType(events: GameEvent[], type: GameEvent["type"]): GameEvent[] {
  return events.filter((e) => e.type === type);
}

export function findUnitByDef(
  state: MatchState,
  side: Side,
  lane: LaneIndex,
  cardId: string,
): CardInstance | undefined {
  return unitAt(state, side, lane).find((u) => u.definitionId === cardId);
}
