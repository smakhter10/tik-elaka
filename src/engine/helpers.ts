import type {
  CardDefinition,
  CardInstance,
  GameEvent,
  LaneIndex,
  LaneState,
  MatchState,
  Side,
  Target,
  V3EventDetails,
} from "./types";
import { getCardDefinition, getLocationDefinition } from "../data/index";
import { getCharacterIdentity, getV3CardDefinition } from "../data/combatV3";
import { newV3CombatState, usesV3, v3RawAttack, v3Target } from "./v3Rules";

export const SIDES: readonly Side[] = ["GUARDIAN", "SHADOW"];

export function otherSide(side: Side): Side {
  return side === "GUARDIAN" ? "SHADOW" : "GUARDIAN";
}

/** Deep clone via structuredClone — MatchState is JSON-serializable. */
export function cloneState(state: MatchState): MatchState {
  return structuredClone(state);
}

export interface PresentationOrigin {
  activation?: number;
  copiedFrom?: string;
}
type EventObserver = (state: MatchState, event: GameEvent, origin?: PresentationOrigin) => void;
const observers = new WeakMap<GameEvent[], EventObserver>();
const origins = new WeakMap<GameEvent[], PresentationOrigin>();

/** Scope observer-only metadata without changing the simulation's event stream. */
export function withPresentationOrigin(events: GameEvent[], origin: PresentationOrigin, apply: () => void) {
  if (!observers.has(events)) { apply(); return; }
  const prior = origins.get(events);
  origins.set(events, { ...prior, ...origin });
  try { apply(); }
  finally {
    if (prior) origins.set(events, prior);
    else origins.delete(events);
  }
}

/** Optional in-process observation, scoped to one resolver call. */
export function resolutionEvents(observer?: EventObserver): GameEvent[] {
  const events: GameEvent[] = [];
  if (observer) observers.set(events, observer);
  return events;
}

export function pushEvent(
  state: MatchState,
  events: GameEvent[],
  ev: Omit<GameEvent, "id" | "turn">,
): GameEvent {
  const lane = ev.data?.lane ?? ev.data?.to;
  const location = typeof lane === "number" ? state.lanes[lane]?.location : undefined;
  const explicitLocation = ev.data?.location;
  const locationId = location?.revealed ? location.definitionId
    : typeof explicitLocation === "string" && state.lanes.some((entry) =>
      entry.location.revealed && entry.location.definitionId === explicitLocation) ? explicitLocation : undefined;
  const locationName = locationId && getLocationDefinition(locationId)?.name;
  const full: GameEvent = { id: state.nextEventId++, turn: state.turn, ...ev };
  if (usesV3(state)) full.v3 = { ...full.v3, phase: state.phase };
  if (locationName) full.data = { ...full.data, locationName };
  events.push(full);
  observers.get(events)?.(state, full, origins.get(events));
  return full;
}

export function nextInstanceId(state: MatchState): string {
  return `c${state.nextInstanceSeq++}`;
}

export function getCardDef(unit: CardInstance): CardDefinition | undefined {
  return unit.definitionId ? getCardDefinition(unit.definitionId) : undefined;
}

export function unitLabel(unit: CardInstance): string {
  const identity = unit.definitionId && getCharacterIdentity(unit.definitionId);
  return (identity && identity.name) || (unit.combat && unit.owner === "SHADOW" ? "Shadow Echo" : "Blank Echo");
}

/** Printed Energy cost; tokens have no printed cost (0). */
export function printedEnergy(unit: CardInstance): number {
  return getCardDef(unit)?.energy ?? 0;
}

/** Printed Attack; blank Echo tokens have no printed Attack (0, per Combat V2 §3). */
export function printedAttack(unit: CardInstance): number {
  return getCardDef(unit)?.attack ?? 0;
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

/** Combat V2 §9: lane score = sum of current HP of living occupants (tokens included). */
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

export function addAttack(
  state: MatchState,
  events: GameEvent[],
  unit: CardInstance,
  delta: number,
  reason = "effect",
  v3?: V3EventDetails,
): number {
  if (delta === 0) return 0;
  const before = unit.attack;
  unit.combat?.attackModifiers.push({ amount: delta, expiresAtTurnEnd: state.turn });
  const after = Math.max(0, unit.combat ? v3RawAttack(unit, state.turn) : before + delta);
  unit.attack = after;
  if (after !== before || unit.combat) {
    pushEvent(state, events, {
      type: "POWER_CHANGED",
      targetIds: [unit.instanceId],
      before,
      after,
      message: `${unitLabel(unit)} Attack ${before} → ${after}`,
      data: unit.combat ? { reason, modifier: delta, lane: unit.lane } : { reason },
      ...(unit.combat && { sourceId: v3?.sourceId, v3: { ...v3, ...v3Target(unit) } }),
    });
  }
  return after - before;
}

export function setAttack(
  state: MatchState,
  events: GameEvent[],
  unit: CardInstance,
  value: number,
  reason = "effect",
): number {
  const before = unit.attack;
  const after = Math.max(0, value);
  unit.attack = after;
  if (after !== before) {
    pushEvent(state, events, {
      type: "POWER_CHANGED",
      targetIds: [unit.instanceId],
      before,
      after,
      message: `${unitLabel(unit)} Attack ${before} → ${after}`,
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
  v3?: V3EventDetails,
): number {
  if (amount <= 0 || (unit.combat && unit.hp <= 0)) return 0;
  const before = unit.hp;
  const after = Math.min(unit.maxHp, before + amount);
  unit.hp = after;
  if (after !== before) {
    pushEvent(state, events, {
      type: "HP_CHANGED",
      targetIds: [unit.instanceId],
      before,
      after,
      message: `${unitLabel(unit)} restored ${after - before} HP (${before} → ${after})`,
      data: { reason: "heal", amount: after - before, lane: unit.lane },
      ...(unit.combat && { sourceId: v3?.sourceId, v3: { ...v3, ...v3Target(unit) } }),
    });
  }
  return after - before;
}

export function addMaxAndCurrentHp(
  state: MatchState,
  events: GameEvent[],
  unit: CardInstance,
  amount: number,
  v3?: V3EventDetails,
): void {
  if (amount <= 0 || (unit.combat && unit.hp <= 0)) return;
  const before = unit.hp;
  unit.maxHp += amount;
  unit.hp = Math.min(unit.maxHp, unit.hp + amount);
  pushEvent(state, events, {
    type: "HP_CHANGED",
    targetIds: [unit.instanceId],
    before,
    after: unit.hp,
    message: `${unitLabel(unit)} max HP +${amount} (${unit.hp}/${unit.maxHp})`,
    data: unit.combat ? { reason: "max-hp", amount, maxHpAdded: amount, lane: unit.lane } : { reason: "max-hp", amount },
    ...(unit.combat && { sourceId: v3?.sourceId, v3: { ...v3, ...v3Target(unit) } }),
  });
}

export function removeUnit(
  state: MatchState,
  events: GameEvent[],
  unit: CardInstance,
  cause = "removed",
  v3?: V3EventDetails,
): void {
  const found = findUnit(state, unit.instanceId);
  if (!found) return;
  found.lane.units[unit.owner][found.slotIndex] = null;
  state.removed.push(unit);
  pushEvent(state, events, {
    type: "CHARACTER_REMOVED",
    actor: unit.owner,
    targetIds: [unit.instanceId],
    message: `${unitLabel(unit)} was destroyed`,
    data: { lane: found.lane.lane, definitionId: unit.definitionId, cause },
    ...(v3 && { v3: { ...v3, ...v3Target(unit) } }),
  });
}

export function summonEcho(
  state: MatchState, events: GameEvent[], side: Side, lane: LaneIndex, sourceId: string,
  stats = { attack: 0, hp: 1 },
  origin?: V3EventDetails,
): CardInstance | null {
  if (availableSlots(state, side, lane) <= 0) return null;
  const slot = firstFreeSlot(state.lanes[lane], side);
  if (slot < 0) return null;
  const v3 = usesV3(state);
  const { attack, hp } = v3 ? { attack: 0, hp: 1 } : stats;
  const token: CardInstance = {
    instanceId: nextInstanceId(state), definitionId: null, owner: side, lane, slot,
    deploymentSequence: state.nextDeploymentSequence++, deploymentTurn: state.turn,
    origin: "SUMMON", attack, hp, maxHp: hp, flags: {},
    ...(v3 && { combat: newV3CombatState() }),
  };
  state.lanes[lane].units[side][slot] = token;
  pushEvent(state, events, {
    type: "TOKEN_SUMMONED", actor: side, sourceId, targetIds: [token.instanceId],
    message: v3 ? `${unitLabel(token)} summoned` : `A blank Echo token (${attack}/${hp}) was summoned`,
    data: { lane }, ...(v3 && { v3: { ...origin, ...v3Target(token) } }),
  });
  return token;
}

export function drawCards(
  state: MatchState,
  events: GameEvent[],
  side: Side,
  count: number,
  origin?: V3EventDetails,
): number {
  const player = state.players[side];
  let drawn = 0;
  for (let i = 0; i < count; i++) {
    if (player.deck.length === 0) break;
    const definitionId = player.deck.shift() as string;
    const instanceId = nextInstanceId(state);
    player.hand.push({ instanceId, definitionId });
    drawn++;
    const identity = getCharacterIdentity(definitionId);
    const variant = usesV3(state) ? getV3CardDefinition(definitionId, side) : undefined;
    pushEvent(state, events, {
      type: "CARD_DRAWN",
      actor: side,
      privateTo: side,
      message: `${side === "GUARDIAN" ? "Guardian" : "Shadow"} drew ${identity?.name ?? definitionId}`,
      data: { definitionId, instanceId },
      ...(origin && { sourceId: origin.sourceId }),
      ...((origin || variant) && { v3: { ...origin, targetVariantId: variant?.id, targetFaction: side } }),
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
  // "Newly deployed" = hand-deployed during the current turn (summons and older units excluded).
  const newlyDeployed = (arr: CardInstance[]): CardInstance[] =>
    arr.filter((u) => u.origin === "HAND" && u.deploymentTurn === state.turn);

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
    case "HIGHEST_POWER_NEWLY_DEPLOYED_ENEMY_HERE": {
      return maxBy(newlyDeployed(enemies), (u) => u.attack);
    }
    case "NEWEST_NEWLY_DEPLOYED_ENEMY_HERE": {
      const pick = newest(newlyDeployed(enemies));
      return pick ? [pick] : [];
    }
    case "NEWLY_DEPLOYED_ENEMIES_HERE":
      return newlyDeployed(enemies);
    case "NEWLY_DEPLOYED_OTHER_ALLIES_HERE":
      return newlyDeployed(otherAllies);
    case "OLDEST_OTHER_NEWLY_DEPLOYED_ALLY_HERE": {
      const pick = oldest(newlyDeployed(otherAllies));
      return pick ? [pick] : [];
    }
    case "OLDEST_OTHER_ALLY_HERE": {
      const pick = oldest(otherAllies);
      return pick ? [pick] : [];
    }
    case "LOWEST_HP_OTHER_ALLY_HERE":
      return minBy(otherAllies, (u) => u.hp);
    case "MOST_INJURED_OTHER_ALLY_HERE": {
      const wounded = otherAllies.filter((u) => u.maxHp - u.hp > 0);
      if (wounded.length === 0) return [];
      return maxBy(wounded, (u) => u.maxHp - u.hp);
    }
    case "MOST_INJURED_ALLY_AT_EACH_ADJACENT": {
      const out: CardInstance[] = [];
      for (const adj of [laneIndex - 1, laneIndex + 1]) {
        if (adj < 0 || adj > 2) continue;
        const wounded = unitsInLane(state.lanes[adj as LaneIndex], side).filter(
          (u) => u.maxHp - u.hp > 0,
        );
        if (wounded.length === 0) continue;
        out.push(...maxBy(wounded, (u) => u.maxHp - u.hp));
      }
      return out;
    }
    case "LOWEST_HP_ALLY_AT_EACH_OTHER_LOCATION": {
      const out: CardInstance[] = [];
      for (const idx of [0, 1, 2] as LaneIndex[]) {
        if (idx === laneIndex) continue;
        out.push(...minBy(unitsInLane(state.lanes[idx], side), (u) => u.hp));
      }
      return out;
    }
    default:
      return [];
  }
}
