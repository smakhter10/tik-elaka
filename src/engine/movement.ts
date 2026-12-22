import type { CardInstance, GameEvent, LaneIndex, MatchState } from "./types";
import {
  addPower,
  availableSlots,
  findUnit,
  firstFreeSlot,
  laneBaseScore,
  pushEvent,
  unitLabel,
} from "./helpers";
import { getLocationDefinition } from "../data/index";

export type MoveMode = "LOWER_ADJACENT_SCORE" | "RIGHT";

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
  // LOWER_ADJACENT_SCORE: compare friendly current-Power sums; left wins ties.
  const candidates: LaneIndex[] = [];
  if (origin - 1 >= 0) candidates.push((origin - 1) as LaneIndex);
  if (origin + 1 <= 2) candidates.push((origin + 1) as LaneIndex);
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0] as LaneIndex;
  const left = candidates[0] as LaneIndex;
  const right = candidates[1] as LaneIndex;
  const leftScore = laneBaseScore(state, unit.owner, left);
  const rightScore = laneBaseScore(state, unit.owner, right);
  return leftScore <= rightScore ? left : right;
}

export interface MoveOptions {
  gainPowerIfMoved?: number;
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

  // Place into destination preserving stats, flags and deployment sequence.
  unit.lane = destination;
  unit.slot = slot;
  destLane.units[unit.owner][slot] = unit;

  pushEvent(state, events, {
    type: "CHARACTER_MOVED",
    actor: unit.owner,
    targetIds: [unit.instanceId],
    message: `${unitLabel(unit)} moved from lane ${origin + 1} to lane ${destination + 1}`,
    data: { from: origin, to: destination },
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
      message: `Nouka Ghat's Ferry Blessing grants +1 Power at the destination`,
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
      message: `Padmar Dwar's Gate of Passage grants +2 Power`,
      data: { location: "TE-L03" },
    });
  }

  if (ferryBonus > 0) addPower(state, events, unit, ferryBonus, "Nouka Ghat");
  if (gateBonus > 0) addPower(state, events, unit, gateBonus, "Padmar Dwar");
  if (opts.gainPowerIfMoved) {
    addPower(state, events, unit, opts.gainPowerIfMoved, "move bonus");
  }

  return true;
}
