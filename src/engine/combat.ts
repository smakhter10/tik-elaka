import type { CardInstance, Condition, GameEvent, LaneIndex, MatchState, Side } from "./types";
import { SIDES, findUnit, otherSide, pushEvent, removeUnit, unitLabel, unitsInLane } from "./helpers";
import { getCardDefinition, getLocationDefinition } from "../data/index";

export interface DamageResult {
  attempted: number;
  prevented: number;
  dealt: number;
  died: boolean;
  survived: boolean;
}

function sideLabel(side: Side): string {
  return side === "GUARDIAN" ? "Guardian" : "Shadow";
}

/**
 * Apply a single damage instance to a unit, honouring location prevention
 * (Lal Durg one-time -2 ward, Bhashar Alok damage immunity), then subtract HP,
 * remove at zero, and report actual positive damage dealt.
 */
export function dealDamage(
  state: MatchState,
  events: GameEvent[],
  target: CardInstance,
  amount: number,
  sourceSide?: Side,
): DamageResult {
  const result: DamageResult = {
    attempted: amount,
    prevented: 0,
    dealt: 0,
    died: false,
    survived: true,
  };
  if (amount <= 0) return result;

  const found = findUnit(state, target.instanceId);
  if (!found) {
    return { ...result, survived: false };
  }
  const laneState = found.lane;
  const loc = laneState.location;
  const handler = loc.revealed
    ? getLocationDefinition(loc.definitionId)?.handler ?? null
    : null;

  let remaining = amount;

  if (handler === "TE-L09") {
    // Bhashar Alok: Echoes here cannot take HP damage from any source.
    result.prevented = amount;
    pushEvent(state, events, {
      type: "DAMAGE_PREVENTED",
      targetIds: [target.instanceId],
      before: amount,
      after: 0,
      message: `${unitLabel(target)} is protected by Bhashar Alok (${amount} damage prevented)`,
      data: { location: "TE-L09" },
    });
    return result;
  }

  if (handler === "TE-L08" && loc.counters[target.owner] === 0) {
    // Lal Durg: first positive damage instance per side reduced by 2.
    loc.counters[target.owner] = 1;
    const reduced = Math.max(0, remaining - 2);
    result.prevented = remaining - reduced;
    remaining = reduced;
    pushEvent(state, events, {
      type: "DAMAGE_PREVENTED",
      targetIds: [target.instanceId],
      before: amount,
      after: remaining,
      message: `Lal Durg's Fortress Ward reduced damage by ${result.prevented}`,
      data: { location: "TE-L08" },
    });
  }

  if (remaining <= 0) {
    result.dealt = 0;
    result.died = false;
    result.survived = true;
    return result;
  }

  const before = target.hp;
  const after = Math.max(0, before - remaining);
  target.hp = after;
  result.dealt = before - after;

  pushEvent(state, events, {
    type: "HP_CHANGED",
    actor: sourceSide,
    targetIds: [target.instanceId],
    before,
    after,
    message: `${unitLabel(target)} took ${result.dealt} damage (${before} → ${after} HP)`,
    data: { reason: "damage", amount: result.dealt, lane: found.lane.lane },
  });
  pushEvent(state, events, {
    type: "DAMAGE_DEALT",
    actor: sourceSide,
    targetIds: [target.instanceId],
    before,
    after,
    message: `${unitLabel(target)} took ${result.dealt} damage`,
    data: { reason: "damage", amount: result.dealt, lane: found.lane.lane },
  });

  if (after === 0) {
    result.died = true;
    result.survived = false;
    removeUnit(state, events, target, "damage");
  } else {
    result.survived = true;
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* Combat V2 §4.5 / §5–§7: automatic simultaneous basic combat         */
/* ------------------------------------------------------------------ */

interface CombatSnapshotUnit {
  instanceId: string;
  definitionId: string | null;
  owner: Side;
  lane: LaneIndex;
  attack: number;
  /** Attack before combat-stage conditional bonuses (for event reporting). */
  entryAttack: number;
  hp: number;
  deploymentSequence: number;
  eligible: boolean;
}

/** Combat V2 §4.5.16: evaluate a combat-stage condition from the shared snapshot. */
function evaluateCombatCondition(
  snapshot: CombatSnapshotUnit[],
  unit: CombatSnapshotUnit,
  condition: Condition,
): boolean {
  const sideUnits = snapshot.filter((u) => u.lane === unit.lane && u.owner === unit.owner);
  const enemies = snapshot.filter((u) => u.lane === unit.lane && u.owner !== unit.owner);
  const otherAllies = sideUnits.filter((u) => u.instanceId !== unit.instanceId);
  switch (condition.type) {
    case "LOCATION_SCORE_LOWER": {
      const own = sideUnits.reduce((sum, u) => sum + u.hp, 0);
      const foe = enemies.reduce((sum, u) => sum + u.hp, 0);
      return own < foe;
    }
    case "NO_OTHER_ALLY_HERE":
      return otherAllies.length === 0;
    case "OTHER_ALLY_HERE":
      return otherAllies.length > 0;
    case "ENEMY_PRESENT_HERE":
      return enemies.length > 0;
    case "ENEMIES_OUTNUMBER_ALL_ALLIES_HERE":
      return enemies.length > sideUnits.length;
    case "AT_LEAST_TWO_ENEMIES_HERE":
      return enemies.length >= 2;
    case "AT_LEAST_TWO_OTHER_ALLIES_HERE":
      return otherAllies.length >= 2;
    case "ALLY_AT_ADJACENT": {
      for (const adj of [unit.lane - 1, unit.lane + 1]) {
        if (adj < 0 || adj > 2) continue;
        if (snapshot.some((u) => u.lane === adj && u.owner === unit.owner)) return true;
      }
      return false;
    }
    default:
      return false;
  }
}

/* ------------------------------------------------------------------ */
/* Overflow reaction event (e.g. Nishor's Second Act)                  */
/* ------------------------------------------------------------------ */

/**
 * Combat V2 §7: a single fixed overflow event against the opposing side at
 * the given lane (weakest current HP first, then deployment sequence).
 * Treated as one damage event for Lal Durg; Bhashar Alok prevents it all.
 * Removes destroyed units together and returns surviving damaged units in
 * ascending deployment sequence so the caller can trigger reactions.
 */
export function applyOverflowAttack(
  state: MatchState,
  events: GameEvent[],
  attackerSide: Side,
  laneIndex: LaneIndex,
  amount: number,
): CardInstance[] {
  const defenderSide = otherSide(attackerSide);
  const lane = state.lanes[laneIndex];
  const enemies = unitsInLane(lane, defenderSide);
  if (amount <= 0 || enemies.length === 0) return [];

  const loc = lane.location;
  const handler = loc.revealed
    ? getLocationDefinition(loc.definitionId)?.handler ?? null
    : null;
  let incoming = amount;

  if (handler === "TE-L09") {
    pushEvent(state, events, {
      type: "DAMAGE_PREVENTED",
      actor: attackerSide,
      targetIds: enemies.map((u) => u.instanceId),
      before: amount,
      after: 0,
      message: `Bhashar Alok prevents ${amount} overflow damage in lane ${laneIndex + 1}`,
      data: {
        location: "TE-L09",
        lane: laneIndex,
        pool: true,
        defenderSide,
        amount,
        prevented: amount,
      },
    });
    return [];
  }
  if (handler === "TE-L08" && loc.counters[defenderSide] === 0) {
    loc.counters[defenderSide] = 1;
    const reduced = Math.max(0, incoming - 2);
    const prevented = incoming - reduced;
    incoming = reduced;
    pushEvent(state, events, {
      type: "DAMAGE_PREVENTED",
      actor: attackerSide,
      targetIds: enemies.map((u) => u.instanceId),
      before: amount,
      after: incoming,
      message: `Lal Durg's Fortress Ward reduced overflow damage by ${prevented}`,
      data: {
        location: "TE-L08",
        lane: laneIndex,
        pool: true,
        defenderSide,
        amount,
        prevented,
      },
    });
  }
  if (incoming <= 0) return [];

  const sorted = enemies
    .slice()
    .sort((a, b) => a.hp - b.hp || a.deploymentSequence - b.deploymentSequence);

  const allocations: Array<{ target: CardInstance; amount: number }> = [];
  let remaining = incoming;
  for (const enemy of sorted) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, enemy.hp);
    if (take <= 0) continue;
    allocations.push({ target: enemy, amount: take });
    remaining -= take;
  }

  const damagedSurvivors: CardInstance[] = [];
  const destroyed: CardInstance[] = [];
  for (const allocation of allocations) {
    const found = findUnit(state, allocation.target.instanceId);
    if (!found) continue;
    const target = found.unit;
    const before = target.hp;
    const after = Math.max(0, before - allocation.amount);
    const actual = before - after;
    if (actual <= 0) continue;
    target.hp = after;
    pushEvent(state, events, {
      type: "HP_CHANGED",
      actor: attackerSide,
      targetIds: [target.instanceId],
      before,
      after,
      message: `${unitLabel(target)} took ${actual} overflow damage (${before} → ${after} HP)`,
      data: { reason: "overflow", amount: actual, lane: laneIndex, attackerSide },
    });
    pushEvent(state, events, {
      type: "DAMAGE_DEALT",
      actor: attackerSide,
      targetIds: [target.instanceId],
      before,
      after,
      message: `${unitLabel(target)} took ${actual} overflow damage`,
      data: { reason: "overflow", amount: actual, lane: laneIndex, attackerSide },
    });
    if (after === 0) destroyed.push(target);
    else damagedSurvivors.push(target);
  }
  for (const unit of destroyed) removeUnit(state, events, unit, "overflow");

  return damagedSurvivors
    .slice()
    .sort((a, b) => a.deploymentSequence - b.deploymentSequence);
}

interface CombatAllocation {
  targetId: string;
  amount: number;
}

interface AttackPlan {
  lane: LaneIndex;
  attackerSide: Side;
  defenderSide: Side;
  /** Effective pooled Attack before prevention. */
  amount: number;
  attackerIds: string[];
  enemyIds: string[];
  prevented: number;
  preventionLocation: string | null;
  /** Incoming damage actually distributed after prevention. */
  incoming: number;
  allocations: CombatAllocation[];
  /** Overflow damage left after every enemy in the lane was destroyed. */
  discarded: number;
}

/** Combat V2 §5: hand-deployed during the current turn, alive at the snapshot. */
export function isBasicAttackEligible(unit: CardInstance, turn: number): boolean {
  return unit.origin === "HAND" && unit.deploymentTurn === turn;
}

/**
 * Resolve Combat V2 automatic basic combat:
 * - capture one shared pre-combat snapshot of all lanes;
 * - sum eligible Attack per side/lane (moved units use their current lane);
 * - compute both sides' prevention and weakest-first overflow allocations
 *   from that snapshot before applying any HP changes;
 * - apply all HP deltas, then remove all destroyed characters together.
 * Returns the surviving units that took positive damage, in ascending
 * deployment sequence, for the caller to trigger reactions after the batch.
 */
export function runAutomaticCombat(state: MatchState, events: GameEvent[]): CardInstance[] {
  const snapshot: CombatSnapshotUnit[] = [];
  for (const lane of state.lanes) {
    for (const owner of SIDES) {
      for (const unit of lane.units[owner]) {
        if (!unit) continue;
        snapshot.push({
          instanceId: unit.instanceId,
          definitionId: unit.definitionId,
          owner,
          lane: lane.lane,
          attack: Math.max(0, unit.attack),
          entryAttack: Math.max(0, unit.attack),
          hp: unit.hp,
          deploymentSequence: unit.deploymentSequence,
          eligible: isBasicAttackEligible(unit, state.turn),
        });
      }
    }
  }

  // Combat V2 §4.5.16 / §5: evaluate combat-stage conditional Attack bonuses
  // from the shared pre-combat snapshot, then clamp the effective Attack to >= 0.
  for (const unit of snapshot) {
    if (!unit.eligible) continue;
    const def = unit.definitionId ? getCardDefinition(unit.definitionId) : undefined;
    const bonuses = def?.ability.combatBonuses ?? [];
    if (bonuses.length === 0) continue;
    let bonus = 0;
    for (const b of bonuses) {
      if (evaluateCombatCondition(snapshot, unit, b.condition)) bonus += b.value;
    }
    if (bonus === 0) continue;
    unit.attack = Math.max(0, unit.entryAttack + bonus);
    if (def) {
      pushEvent(state, events, {
        type: "ABILITY_TRIGGERED",
        actor: unit.owner,
        sourceId: unit.instanceId,
        message: `${def.name}'s ${def.ability.name} triggered`,
        data: { ability: def.ability.name, trigger: "COMBAT" },
      });
    }
    pushEvent(state, events, {
      type: "POWER_CHANGED",
      actor: unit.owner,
      targetIds: [unit.instanceId],
      before: unit.entryAttack,
      after: unit.attack,
      message: `${def?.name ?? "Unit"} Attack ${unit.entryAttack} → ${unit.attack} (combat bonus)`,
      data: { reason: "combat-bonus" },
    });
  }

  // Compute all incoming pools, prevention consumption and overflow allocations
  // from the shared snapshot before any state (HP/death) is mutated.
  const plans: AttackPlan[] = [];
  for (const laneIndex of [0, 1, 2] as LaneIndex[]) {
    for (const attackerSide of SIDES) {
      const defenderSide = otherSide(attackerSide);
      const attackers = snapshot
        .filter(
          (u) =>
            u.lane === laneIndex &&
            u.owner === attackerSide &&
            u.eligible &&
            u.attack > 0,
        )
        .sort((a, b) => a.deploymentSequence - b.deploymentSequence);
      const amount = attackers.reduce((sum, u) => sum + u.attack, 0);
      if (amount <= 0) continue;

      const enemies = snapshot
        .filter((u) => u.lane === laneIndex && u.owner === defenderSide)
        .sort((a, b) => a.hp - b.hp || a.deploymentSequence - b.deploymentSequence);

      const plan: AttackPlan = {
        lane: laneIndex,
        attackerSide,
        defenderSide,
        amount,
        attackerIds: attackers.map((u) => u.instanceId),
        enemyIds: enemies.map((u) => u.instanceId),
        prevented: 0,
        preventionLocation: null,
        incoming: amount,
        allocations: [],
        discarded: 0,
      };

      // §6.1: an empty opposing lane wastes the whole pool and consumes nothing.
      if (enemies.length === 0) {
        plan.discarded = amount;
        plans.push(plan);
        continue;
      }

      // §6.2 / §7: lane-wide prevention applies to the pooled event once.
      const loc = state.lanes[laneIndex].location;
      const handler = loc.revealed
        ? getLocationDefinition(loc.definitionId)?.handler ?? null
        : null;

      if (handler === "TE-L09") {
        // Bhashar Alok: full immunity; pool prevented, no reactions from 0.
        plan.prevented = amount;
        plan.preventionLocation = "TE-L09";
        plan.incoming = 0;
      } else if (handler === "TE-L08" && loc.counters[defenderSide] === 0) {
        // Lal Durg: first positive incoming damage event per defending side.
        loc.counters[defenderSide] = 1;
        const reduced = Math.max(0, amount - 2);
        plan.prevented = amount - reduced;
        plan.preventionLocation = "TE-L08";
        plan.incoming = reduced;
      }

      // §6.3-6.5: weakest current HP first, oldest deployment sequence breaks ties.
      const remainingHp = new Map<string, number>();
      for (const enemy of enemies) remainingHp.set(enemy.instanceId, enemy.hp);
      let remaining = plan.incoming;
      for (const enemy of enemies) {
        if (remaining <= 0) break;
        const hp = remainingHp.get(enemy.instanceId) ?? 0;
        const take = Math.min(remaining, hp);
        if (take <= 0) continue;
        plan.allocations.push({ targetId: enemy.instanceId, amount: take });
        remainingHp.set(enemy.instanceId, hp - take);
        remaining -= take;
      }
      plan.discarded = remaining;
      plans.push(plan);
    }
  }

  // Emit pool attacks and prevention first (no HP changes yet).
  for (const plan of plans) {
    pushEvent(state, events, {
      type: "ATTACK_POOL",
      actor: plan.attackerSide,
      message: `${sideLabel(plan.attackerSide)} basic attack pool in lane ${plan.lane + 1}: ${plan.amount} Attack`,
      data: {
        lane: plan.lane,
        attackerSide: plan.attackerSide,
        defenderSide: plan.defenderSide,
        amount: plan.amount,
        attackerIds: plan.attackerIds,
        targetIds: plan.enemyIds,
        prevented: plan.prevented,
        discarded: plan.discarded,
      },
    });

    if (plan.prevented > 0 && plan.preventionLocation === "TE-L09") {
      pushEvent(state, events, {
        type: "DAMAGE_PREVENTED",
        actor: plan.attackerSide,
        targetIds: plan.enemyIds,
        before: plan.amount,
        after: 0,
        message: `Bhashar Alok prevents ${plan.amount} basic attack damage in lane ${plan.lane + 1}`,
        data: {
          location: "TE-L09",
          basic: true,
          lane: plan.lane,
          pool: true,
          defenderSide: plan.defenderSide,
          amount: plan.amount,
          prevented: plan.amount,
        },
      });
    } else if (plan.prevented > 0 && plan.preventionLocation === "TE-L08") {
      pushEvent(state, events, {
        type: "DAMAGE_PREVENTED",
        actor: plan.attackerSide,
        targetIds: plan.enemyIds,
        before: plan.amount,
        after: plan.incoming,
        message: `Lal Durg's Fortress Ward reduced lane ${plan.lane + 1} basic attack damage by ${plan.prevented}`,
        data: {
          location: "TE-L08",
          basic: true,
          lane: plan.lane,
          pool: true,
          defenderSide: plan.defenderSide,
          amount: plan.amount,
          prevented: plan.prevented,
        },
      });
    }
  }

  // Apply all basic-combat HP deltas from the snapshot allocations together.
  const damagedSurvivors: CardInstance[] = [];
  const destroyed: CardInstance[] = [];
  for (const plan of plans) {
    for (const allocation of plan.allocations) {
      const found = findUnit(state, allocation.targetId);
      if (!found) continue;
      const target = found.unit;
      const before = target.hp;
      const after = Math.max(0, before - allocation.amount);
      const actual = before - after;
      if (actual <= 0) continue;
      target.hp = after;

      pushEvent(state, events, {
        type: "HP_CHANGED",
        actor: plan.attackerSide,
        targetIds: [target.instanceId],
        before,
        after,
        message: `${unitLabel(target)} took ${actual} basic combat damage (${before} → ${after} HP)`,
        data: {
          reason: "basic-combat",
          amount: actual,
          lane: plan.lane,
          attackerSide: plan.attackerSide,
        },
      });
      pushEvent(state, events, {
        type: "DAMAGE_DEALT",
        actor: plan.attackerSide,
        targetIds: [target.instanceId],
        before,
        after,
        message: `${unitLabel(target)} took ${actual} basic combat damage`,
        data: {
          reason: "basic-combat",
          amount: actual,
          lane: plan.lane,
          attackerSide: plan.attackerSide,
        },
      });

      if (after === 0) destroyed.push(target);
      else damagedSurvivors.push(target);
    }
  }

  // §4.5.19: remove all destroyed characters after both sides' deltas commit.
  for (const unit of destroyed) {
    removeUnit(state, events, unit, "basic-combat");
  }

  return damagedSurvivors
    .slice()
    .sort((a, b) => a.deploymentSequence - b.deploymentSequence);
}
