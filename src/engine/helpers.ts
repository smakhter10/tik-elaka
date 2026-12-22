import type {
  CardDefinition,
  CardInstance,
  GameEvent,
  LaneIndex,
  LaneState,
  MatchState,
  Side,
  Target,
} from "./types";
import { getCardDefinition } from "../data/index";

export const SIDES: readonly Side[] = ["GUARDIAN", "SHADOW"];

export function otherSide(side: Side): Side {
  return side === "GUARDIAN" ? "SHADOW" : "GUARDIAN";
}

/** Deep clone via structuredClone — MatchState is JSON-serializable. */
export function cloneState(state: MatchState): MatchState {
  return structuredClone(state);
}

export function pushEvent(
  state: MatchState,
  events: GameEvent[],
  ev: Omit<GameEvent, "id" | "turn">,
): GameEvent {
  const full: GameEvent = { id: state.nextEventId++, turn: state.turn, ...ev };
  events.push(full);
  return full;
}

export function nextInstanceId(state: MatchState): string {
  return `c${state.nextInstanceSeq++}`;
}

export function getCardDef(unit: CardInstance): CardDefinition | undefined {
  return unit.definitionId ? getCardDefinition(unit.definitionId) : undefined;
}

export function unitLabel(unit: CardInstance): string {
  return getCardDef(unit)?.name ?? "Blank Echo";
}

/** Printed Energy cost; tokens have no printed cost (0). */
export function printedEnergy(unit: CardInstance): number {
  return getCardDef(unit)?.energy ?? 0;
}

/** Printed Power; blank Echo tokens are 1/1. */
export function printedPower(unit: CardInstance): number {
  return getCardDef(unit)?.power ?? 1;
}

export function unitsInLane(lane: LaneState, side: Side): CardInstance[] {
  const out: CardInstance[] = [];
  for (const u of lane.units[side]) {
    if (u) out.push(u);
  }
  return out;
}

export function allUnits(state: MatchState): CardInstance[] {
  const out: CardInstance[] = [];
  for (const lane of state.lanes) {
    for (const side of SIDES) {
      for (const u of lane.units[side]) {
        if (u) out.push(u);
      }
    }
  }
  return out;
}

export function allUnitsOfSide(state: MatchState, side: Side): CardInstance[] {
  const out: CardInstance[] = [];
  for (const lane of state.lanes) {
    for (const u of lane.units[side]) {
      if (u) out.push(u);
    }
  }
  return out;
}

export interface UnitLocation {
  unit: CardInstance;
  lane: LaneState;
  slotIndex: number;
}

export function findUnit(state: MatchState, instanceId: string): UnitLocation | null {
  for (const lane of state.lanes) {
    for (const side of SIDES) {
      const arr = lane.units[side];
      for (let i = 0; i < arr.length; i++) {
        const u = arr[i];
        if (u && u.instanceId === instanceId) {
          return { unit: u, lane, slotIndex: i };
        }
      }
    }
  }
  return null;
}

export function occupantsCount(lane: LaneState, side: Side): number {
  let n = 0;
  for (const u of lane.units[side]) if (u) n++;
  return n;
}

export function reservationsFor(state: MatchState, side: Side, lane: LaneIndex): number {
  return state.players[side].pending.filter((p) => p.lane === lane).length;
}

/** Four minus occupants minus unresolved reservations on that side. */
export function availableSlots(state: MatchState, side: Side, lane: LaneIndex): number {
  return 4 - occupantsCount(state.lanes[lane], side) - reservationsFor(state, side, lane);
}

export function firstFreeSlot(lane: LaneState, side: Side): number {
  const arr = lane.units[side];
  for (let i = 0; i < arr.length; i++) {
    if (!arr[i]) return i;
  }
  return -1;
}

export function sortByOldest(units: CardInstance[]): CardInstance[] {
  return units.slice().sort((a, b) => a.deploymentSequence - b.deploymentSequence);
}

export function laneBaseScore(state: MatchState, side: Side, lane: LaneIndex): number {
  let sum = 0;
  for (const u of state.lanes[lane].units[side]) {
    if (u) sum += u.power;
  }
  return sum;
}

export function laneHpTotal(state: MatchState, side: Side, lane: LaneIndex): number {
  let sum = 0;
  for (const u of state.lanes[lane].units[side]) {
    if (u) sum += u.hp;
  }
  return sum;
}

/* ------------------------------------------------------------------ */
/* Stat mutation primitives (operate on a cloned state)                */
/* ------------------------------------------------------------------ */

export function addPower(
  state: MatchState,
  events: GameEvent[],
  unit: CardInstance,
  delta: number,
  reason = "effect",
): number {
  if (delta === 0) return 0;
  const before = unit.power;
  const after = Math.max(0, before + delta);
  unit.power = after;
  if (after !== before) {
    pushEvent(state, events, {
      type: "POWER_CHANGED",
      targetIds: [unit.instanceId],
      before,
      after,
      message: `${unitLabel(unit)} Power ${before} → ${after}`,
      data: { reason },
    });
  }
  return after - before;
}

export function setPower(
  state: MatchState,
  events: GameEvent[],
  unit: CardInstance,
  value: number,
  reason = "effect",
): number {
  const before = unit.power;
  const after = Math.max(0, value);
  unit.power = after;
  if (after !== before) {
    pushEvent(state, events, {
      type: "POWER_CHANGED",
      targetIds: [unit.instanceId],
      before,
      after,
      message: `${unitLabel(unit)} Power ${before} → ${after}`,
      data: { reason },
    });
  }
  return after - before;
}

export function healUnit(
  state: MatchState,
  events: GameEvent[],
  unit: CardInstance,
  amount: number,
): number {
  if (amount <= 0) return 0;
  const before = unit.hp;
  const after = Math.min(unit.maxHp, before + amount);
  unit.hp = after;
  if (after !== before) {
    pushEvent(state, events, {
      type: "HP_CHANGED",
      targetIds: [unit.instanceId],
      before,
      after,
      message: `${unitLabel(unit)} healed ${before} → ${after} HP`,
      data: { reason: "heal" },
    });
  }
  return after - before;
}

export function addMaxAndCurrentHp(
  state: MatchState,
  events: GameEvent[],
  unit: CardInstance,
  amount: number,
): void {
  if (amount <= 0) return;
  const before = unit.hp;
  unit.maxHp += amount;
  unit.hp = Math.min(unit.maxHp, unit.hp + amount);
  pushEvent(state, events, {
    type: "HP_CHANGED",
    targetIds: [unit.instanceId],
    before,
    after: unit.hp,
    message: `${unitLabel(unit)} max HP +${amount} (${unit.hp}/${unit.maxHp})`,
    data: { reason: "max-hp" },
  });
}

export function removeUnit(state: MatchState, events: GameEvent[], unit: CardInstance): void {
  const found = findUnit(state, unit.instanceId);
  if (!found) return;
  found.lane.units[unit.owner][found.slotIndex] = null;
  state.removed.push(unit);
  pushEvent(state, events, {
    type: "CHARACTER_REMOVED",
    actor: unit.owner,
    targetIds: [unit.instanceId],
    message: `${unitLabel(unit)} was removed`,
    data: { lane: found.lane.lane, definitionId: unit.definitionId },
  });
}

export function drawCards(
  state: MatchState,
  events: GameEvent[],
  side: Side,
  count: number,
): number {
  const player = state.players[side];
  let drawn = 0;
  for (let i = 0; i < count; i++) {
    if (player.deck.length === 0) break;
    const definitionId = player.deck.shift() as string;
    const instanceId = nextInstanceId(state);
    player.hand.push({ instanceId, definitionId });
    drawn++;
    const def = getCardDefinition(definitionId);
    pushEvent(state, events, {
      type: "CARD_DRAWN",
      actor: side,
      privateTo: side,
      message: `${side === "GUARDIAN" ? "Guardian" : "Shadow"} drew ${def?.name ?? definitionId}`,
      data: { definitionId, instanceId },
    });
  }
  return drawn;
}

/** Resolve a Target selector to the list of affected units. */
export function resolveTargets(
  state: MatchState,
  side: Side,
  source: CardInstance,
  laneIndex: LaneIndex,
  target: Target,
): CardInstance[] {
  const lane = state.lanes[laneIndex];
  const enemy = otherSide(side);
  const allies = unitsInLane(lane, side);
  const enemies = unitsInLane(lane, enemy);
  const otherAllies = allies.filter((u) => u.instanceId !== source.instanceId);

  const oldest = (arr: CardInstance[]): CardInstance | null => {
    if (arr.length === 0) return null;
    let best = arr[0] as CardInstance;
    for (const u of arr) {
      if (u.deploymentSequence < best.deploymentSequence) best = u;
    }
    return best;
  };
  const newest = (arr: CardInstance[]): CardInstance | null => {
    if (arr.length === 0) return null;
    let best = arr[0] as CardInstance;
    for (const u of arr) {
      if (u.deploymentSequence > best.deploymentSequence) best = u;
    }
    return best;
  };
  const minBy = (arr: CardInstance[], key: (u: CardInstance) => number): CardInstance[] => {
    if (arr.length === 0) return [];
    let bestVal = Infinity;
    for (const u of arr) {
      const v = key(u);
      if (v < bestVal) bestVal = v;
    }
    const tied = arr.filter((u) => key(u) === bestVal);
    const pick = oldest(tied);
    return pick ? [pick] : [];
  };
  const maxBy = (arr: CardInstance[], key: (u: CardInstance) => number): CardInstance[] => {
    if (arr.length === 0) return [];
    let bestVal = -Infinity;
    for (const u of arr) {
      const v = key(u);
      if (v > bestVal) bestVal = v;
    }
    const tied = arr.filter((u) => key(u) === bestVal);
    const pick = oldest(tied);
    return pick ? [pick] : [];
  };

  switch (target) {
    case "SELF":
      return [source];
    case "OTHER_ALLIES_HERE":
      return otherAllies;
    case "ENEMIES_HERE":
      return enemies;
    case "HIGHEST_HP_ENEMY_HERE":
      return maxBy(enemies, (u) => u.hp);
    case "LOWEST_HP_ENEMY_HERE":
      return minBy(enemies, (u) => u.hp);
    case "HIGHEST_POWER_ENEMY_HERE":
      return maxBy(enemies, (u) => u.power);
    case "NEWEST_ENEMY_HERE": {
      const pick = newest(enemies);
      return pick ? [pick] : [];
    }
    case "OLDEST_OTHER_ALLY_HERE": {
      const pick = oldest(otherAllies);
      return pick ? [pick] : [];
    }
    case "LOWEST_POWER_OTHER_ALLY_HERE":
      return minBy(otherAllies, (u) => u.power);
    case "LOWEST_HP_OTHER_ALLY_HERE":
      return minBy(otherAllies, (u) => u.hp);
    case "MOST_INJURED_OTHER_ALLY_HERE": {
      const wounded = otherAllies.filter((u) => u.maxHp - u.hp > 0);
      if (wounded.length === 0) return [];
      return maxBy(wounded, (u) => u.maxHp - u.hp);
    }
    case "OLDEST_ALLY_AT_EACH_ADJACENT": {
      const out: CardInstance[] = [];
      for (const adj of [laneIndex - 1, laneIndex + 1]) {
        if (adj < 0 || adj > 2) continue;
        const pick = oldest(unitsInLane(state.lanes[adj as LaneIndex], side));
        if (pick) out.push(pick);
      }
      return out;
    }
    case "LOWEST_POWER_ALLY_AT_EACH_OTHER_LOCATION": {
      const out: CardInstance[] = [];
      for (const idx of [0, 1, 2] as LaneIndex[]) {
        if (idx === laneIndex) continue;
        const pick = minBy(unitsInLane(state.lanes[idx], side), (u) => u.power);
        out.push(...pick);
      }
      return out;
    }
    default:
      return [];
  }
}
