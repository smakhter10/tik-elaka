import type { CardInstance, GameEvent, LaneIndex, MatchState, V3EventDetails } from "./types";
import {
  addAttack,
  addMaxAndCurrentHp,
  availableSlots,
  findUnit,
  firstFreeSlot,
  pushEvent,
  unitLabel,
  otherSide,
} from "./helpers";
import { getLocationDefinition } from "../data/index";
import { lowestAdjacentScore } from "./v3Actions";
import { v3Target } from "./v3Rules";

export type MoveMode = "LOWER_ADJACENT_SCORE" | "LOWER_ADJACENT_ENEMY_SCORE" | "RIGHT";

function handlerOf(state: MatchState, lane: LaneIndex): string | null {
  const loc = state.lanes[lane].location;
  if (!loc.revealed) return null;
  return getLocationDefinition(loc.definitionId)?.handler ?? null;
}

/** Choose the physical destination lane for a move, ignoring space checks. */
export function chooseMoveDestination(
  state: MatchState,
  unit: CardInstance,
  mode: MoveMode,
): LaneIndex | null {
  const origin = unit.lane;
  if (mode === "RIGHT") {
    return origin < 2 ? ((origin + 1) as LaneIndex) : null;
  }
  return lowestAdjacentScore(state, origin, mode === "LOWER_ADJACENT_ENEMY_SCORE" ? otherSide(unit.owner) : unit.owner);
}

export interface MoveOptions {
  gainPowerIfMoved?: number;
  origin?: V3EventDetails;
}

/**
 * Attempt to move a unit to a destination lane. Fails without fallback when
 * the chosen destination has no available slot (respecting reservations).
 * Preserves stats, flags and deployment sequence; never re-triggers entry.
 */
export function moveUnitToLane(
  state: MatchState,
  events: GameEvent[],
  unit: CardInstance,
  destination: LaneIndex,
  opts: MoveOptions = {},
): boolean {
  const origin = unit.lane;
  if (destination === origin) return false;
  if (availableSlots(state, unit.owner, destination) <= 0) return false;

  const found = findUnit(state, unit.instanceId);
  if (!found) return false;

  const destLane = state.lanes[destination];
  const slot = firstFreeSlot(destLane, unit.owner);
  if (slot < 0) return false;

  // Remove from origin.
  found.lane.units[unit.owner][found.slotIndex] = null;

  // Place into destination preserving stats, flags and deployment fields.
  unit.lane = destination;
  unit.slot = slot;
  destLane.units[unit.owner][slot] = unit;

  pushEvent(state, events, {
    type: "CHARACTER_MOVED",
    actor: unit.owner,
    targetIds: [unit.instanceId],
    message: `${unitLabel(unit)} moved from lane ${origin + 1} to lane ${destination + 1}`,
    data: { from: origin, to: destination, ...(unit.combat && { fromSlot: found.slotIndex, toSlot: slot }) },
    ...(unit.combat && { sourceId: opts.origin?.sourceId,
      v3: { sourceLane: origin, ...opts.origin, ...v3Target(unit) } }),
  });

  // Origin departure effects.
  const originHandler = handlerOf(state, origin);
  const originLoc = state.lanes[origin].location;
  let ferryBonus = 0;
  if (originHandler === "TE-L10" && originLoc.counters[unit.owner] === 0) {
    originLoc.counters[unit.owner] = 1;
    ferryBonus = 1;
    pushEvent(state, events, {
      type: "LOCATION_TRIGGERED",
      actor: unit.owner,
      targetIds: [unit.instanceId],
      message: `Nouka Ghat's Ferry Blessing grants +1 max/current HP at the destination`,
      data: { location: "TE-L10" },
    });
  }
  // Destination arrival effects.
  const destHandler = handlerOf(state, destination);
  const destLoc = state.lanes[destination].location;
  let gateBonus = 0;
  if (destHandler === "TE-L03" && destLoc.counters[unit.owner] === 0) {
    destLoc.counters[unit.owner] = 1;
    gateBonus = 2;
    pushEvent(state, events, {
      type: "LOCATION_TRIGGERED",
      actor: unit.owner,
      targetIds: [unit.instanceId],
      message: `Padmar Dwar's Gate of Passage grants +2 max/current HP`,
      data: { location: "TE-L03" },
    });
  }

  if (ferryBonus > 0) addMaxAndCurrentHp(state, events, unit, ferryBonus);
  if (gateBonus > 0) addMaxAndCurrentHp(state, events, unit, gateBonus);
  if (opts.gainPowerIfMoved) {
    addAttack(state, events, unit, opts.gainPowerIfMoved, "move bonus");
  }

  return true;
}
