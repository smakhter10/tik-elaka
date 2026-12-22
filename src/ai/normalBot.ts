import type {
  CardDefinition,
  Effect,
  LaneIndex,
  PlannedPlay,
  PlayerView,
  PublicUnit,
} from "../engine/types";
import { getCardDefinition } from "../data/index";
import { nextRandom } from "../engine/rng";
import { otherSide } from "../engine/helpers";
import type { BotPlan } from "./randomBot";

function laneCapacity(view: PlayerView, lane: LaneIndex): number {
  const occ = view.lanes[lane].units[view.side].filter((u) => u !== null).length;
  return 4 - occ;
}

function unitsAt(view: PlayerView, lane: LaneIndex, side: PlayerView["side"]): PublicUnit[] {
  return view.lanes[lane].units[side].filter((u): u is PublicUnit => u !== null);
}

function countAlliesAtAdjacent(view: PlayerView, lane: LaneIndex): PublicUnit[] {
  const out: PublicUnit[] = [];
  for (const adj of [lane - 1, lane + 1]) {
    if (adj < 0 || adj > 2) continue;
    out.push(...unitsAt(view, adj as LaneIndex, view.side));
  }
  return out;
}

function effectValue(
  view: PlayerView,
  def: CardDefinition,
  lane: LaneIndex,
  effect: Effect,
): number {
  const side = view.side;
  const enemy = otherSide(side);
  const allies = unitsAt(view, lane, side);
  const enemies = unitsAt(view, lane, enemy);
  const woundedAllies = allies.filter((u) => u.hp < u.maxHp);
  const adjAllies = countAlliesAtAdjacent(view, lane);

  switch (effect.type) {
    case "ADD_POWER": {
      switch (effect.target) {
        case "SELF":
          return effect.value * 0.5;
        case "OTHER_ALLIES_HERE":
          return allies.length * effect.value * 0.45;
        case "OLDEST_OTHER_ALLY_HERE":
        case "LOWEST_POWER_OTHER_ALLY_HERE":
          return allies.length > 0 ? effect.value * 0.45 : 0;
        case "OLDEST_ALLY_AT_EACH_ADJACENT":
          return Math.min(adjAllies.length, 2) * effect.value * 0.4;
        case "LOWEST_POWER_ALLY_AT_EACH_OTHER_LOCATION": {
          let count = 0;
          for (const l of [0, 1, 2] as LaneIndex[]) {
            if (l !== lane && unitsAt(view, l, side).length > 0) count++;
          }
          return count * effect.value * 0.45;
        }
        default:
          return effect.value * 0.25;
      }
    }
    case "ADD_POWER_CAPPED":
      return effect.value * 0.4;
    case "REDUCE_POWER": {
      if (enemies.length === 0) return 0;
      if (effect.target === "ENEMIES_HERE") {
        const total = enemies.reduce((s, u) => s + u.power, 0);
        return Math.min(effect.value * enemies.length, total) * 0.5;
      }
      return Math.min(effect.value, 3) * 0.5;
    }
    case "DAMAGE": {
      if (enemies.length === 0) return 0;
      const kills = enemies.some((e) => e.hp <= effect.value) ? 1.0 : 0;
      return effect.value * 0.7 + kills;
    }
    case "HEAL": {
      switch (effect.target) {
        case "OTHER_ALLIES_HERE":
          return (
            woundedAllies.reduce(
              (s, u) => s + Math.min(effect.value, u.maxHp - u.hp),
              0,
            ) * 0.35
          );
        case "MOST_INJURED_OTHER_ALLY_HERE":
          return woundedAllies.length > 0 ? Math.min(effect.value, 3) * 0.35 : 0;
        case "OLDEST_ALLY_AT_EACH_ADJACENT": {
          const wounded = adjAllies.filter((u) => u.hp < u.maxHp);
          return wounded.length * effect.value * 0.3;
        }
        default:
          return 0;
      }
    }
    case "ADD_MAX_AND_CURRENT_HP": {
      if (effect.target === "OTHER_ALLIES_HERE") {
        return allies.length * effect.value * 0.45;
      }
      if (effect.target === "LOWEST_HP_OTHER_ALLY_HERE") {
        return allies.length > 0 ? effect.value * 0.45 : 0;
      }
      return 0;
    }
    case "DRAW":
      return 1.2 * effect.value;
    case "SUMMON_TOKEN":
      return 1.0 * effect.count;
    case "MOVE":
      return 0.4;
    case "CONDITIONAL":
      return effect.then.reduce((s, e) => s + effectValue(view, def, lane, e), 0) * 0.7;
    case "COPY_STRONGEST_ENEMY_POWER": {
      if (enemies.length === 0) return 0;
      const strongest = Math.max(...enemies.map((e) => e.power));
      return Math.max(0, Math.min(effect.max, strongest) - def.power) * 0.5;
    }
    case "COPY_PRINTED_POWER_STRONGEST_OTHER_ALLY":
      return allies.length > 0 ? 1.2 : 0;
    case "GAIN_POWER_PER_OTHER_ALLY":
      return Math.min(allies.length, effect.max) * 0.5;
    case "REDUCE_POWER_AND_DAMAGE":
      return enemies.length > 0 ? effect.power * 0.4 + effect.damage * 0.7 : 0;
    case "HEAL_AND_BUFF": {
      if (effect.target === "MOST_INJURED_OTHER_ALLY_HERE") {
        return woundedAllies.length > 0
          ? effect.heal * 0.3 + effect.power * 0.45
          : 0;
      }
      return allies.length > 0 ? effect.heal * 0.2 + effect.power * 0.45 : 0;
    }
    case "NAHID_RALLY":
      return allies.length * 0.45 + (allies.length >= 2 ? 0.5 : 0);
    default:
      return 0;
  }
}

function estimateAbilityValue(
  view: PlayerView,
  def: CardDefinition,
  lane: LaneIndex,
): number {
  let total = 0;
  for (const effect of def.ability.effects) {
    total += effectValue(view, def, lane, effect);
  }
  return total;
}

function estimateLocationSynergy(
  view: PlayerView,
  def: CardDefinition,
  lane: LaneIndex,
): number {
  const loc = view.lanes[lane].location;
  if (!loc.revealed || !loc.definitionId) return 0;
  const side = view.side;
  const alliesHere = unitsAt(view, lane, side).length;
  let v = 0;
  switch (loc.definitionId) {
    case "TE-L11":
      if ((def.energy === 1 || def.energy === 2) && loc.counters[side] === 0) v += 2.5;
      break;
    case "TE-L15":
      if (def.energy >= 5) v += 2.5;
      break;
    case "TE-L05":
      if (def.energy === 2 && loc.counters[side] === 0) v += 1.8;
      break;
    case "TE-L04":
    case "TE-L13":
    case "TE-L16":
      if (view.turn <= 2) v += 0.5;
      break;
    case "TE-L14":
      if (alliesHere >= 1) v -= 0.5;
      break;
    case "TE-L02":
      if (alliesHere === 0) v += 0.5;
      if (alliesHere >= 2) v -= 0.3;
      break;
    case "TE-L18":
      if (view.turn <= 3 && alliesHere === 1) v += 0.8;
      break;
    case "TE-L06":
      if (view.turn <= 3) v += 0.4;
      break;
    case "TE-L08":
      v += 0.3;
      break;
    default:
      break;
  }
  return v;
}

function estimateCardLaneValue(
  view: PlayerView,
  def: CardDefinition,
  lane: LaneIndex,
): number {
  const enemy = otherSide(view.side);
  const base = def.power * 1.0 + def.hp * 0.45;
  const myPower = view.lanes[lane].scores[view.side];
  const enemyPower = view.lanes[lane].scores[enemy];
  let contest = 0.2;
  if (myPower <= enemyPower) {
    contest = 0.6 + Math.min(1.2, (enemyPower - myPower + def.power) * 0.15);
  }
  return base + contest + estimateAbilityValue(view, def, lane) + estimateLocationSynergy(view, def, lane);
}

/** Higher priority value = should be resolved later (after other allies exist). */
function orderPriority(def: CardDefinition): number {
  const scan = (effects: Effect[]): boolean => {
    for (const e of effects) {
      switch (e.type) {
        case "ADD_POWER":
        case "ADD_MAX_AND_CURRENT_HP":
          if (e.target !== "SELF") return true;
          break;
        case "HEAL":
          if (e.target !== "SELF") return true;
          break;
        case "MOVE":
        case "NAHID_RALLY":
        case "GAIN_POWER_PER_OTHER_ALLY":
        case "COPY_PRINTED_POWER_STRONGEST_OTHER_ALLY":
        case "HEAL_AND_BUFF":
          return true;
        case "CONDITIONAL":
          if (scan(e.then)) return true;
          break;
        default:
          break;
      }
    }
    return false;
  };
  return scan(def.ability.effects) ? 1 : 0;
}

/**
 * Normal heuristic bot. Consumes only the redacted PlayerView (own hand,
 * public board, revealed locations, own Energy) — no hidden information.
 * Greedily selects affordable (card, lane) plays by heuristic value density,
 * then orders setup-first so buff/support abilities resolve after bodies.
 */
export function chooseNormalPlan(view: PlayerView, rngState: number): BotPlan {
  let rng = rngState;
  const side = view.side;
  const capacity: [number, number, number] = [
    laneCapacity(view, 0),
    laneCapacity(view, 1),
    laneCapacity(view, 2),
  ];
  let energy = view.energy[side];

  interface Candidate {
    cardInstanceId: string;
    def: CardDefinition;
    lane: LaneIndex;
    value: number;
    score: number;
    priority: number;
    jitter: number;
  }

  const candidates: Candidate[] = [];
  for (const handCard of view.hand) {
    const def = getCardDefinition(handCard.definitionId);
    if (!def) continue;
    if (def.energy > energy) continue;
    for (const lane of [0, 1, 2] as LaneIndex[]) {
      if (capacity[lane] <= 0) continue;
      const r = nextRandom(rng);
      rng = r.state;
      const value = estimateCardLaneValue(view, def, lane);
      const score = value / (def.energy * 0.6 + 0.4);
      candidates.push({
        cardInstanceId: handCard.instanceId,
        def,
        lane,
        value,
        score,
        priority: orderPriority(def),
        jitter: r.value * 0.001,
      });
    }
  }

  candidates.sort((a, b) => b.score + b.jitter - (a.score + a.jitter));

  const selected: Candidate[] = [];
  const usedCards = new Set<string>();
  const laneCount: [number, number, number] = [0, 0, 0];

  for (const c of candidates) {
    if (usedCards.has(c.cardInstanceId)) continue;
    if (c.def.energy > energy) continue;
    if (laneCount[c.lane] >= capacity[c.lane]) continue;
    if (c.value <= 0) continue;
    selected.push(c);
    usedCards.add(c.cardInstanceId);
    energy -= c.def.energy;
    laneCount[c.lane] += 1;
  }

  selected.sort((a, b) => a.priority - b.priority);

  const plays: PlannedPlay[] = selected.map((c) => ({
    cardInstanceId: c.cardInstanceId,
    lane: c.lane,
  }));
  return { plays, rngState: rng };
}
