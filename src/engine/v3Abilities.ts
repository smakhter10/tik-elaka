import { laneHpTotal, otherSide, unitsInLane } from "./helpers";
import { adjacentLanes, isNewDeployment, livingUnit, selectReactivationTarget, selectV3Unit } from "./v3Actions";
import type { V3UnitRank } from "./v3Actions";
import { v3CombatCondition, type V3AbilityHandlers, type V3AbilityRegistry, type V3Resolution } from "./v3Combat";
import { printedUnitAttack } from "./v3Rules";
import type { CardInstance } from "./types";

type Effect = NonNullable<V3AbilityHandlers["ON_DEPLOY"]>;
type CombatCondition = Parameters<typeof v3CombatCondition>[2];

function allies(ctx: V3Resolution, source: CardInstance, lane = source.lane) {
  return unitsInLane(ctx.state.lanes[lane], source.owner).filter((unit) => unit.hp > 0);
}

function others(ctx: V3Resolution, source: CardInstance) {
  return allies(ctx, source).filter((ally) => ally.instanceId !== source.instanceId);
}

function enemies(ctx: V3Resolution, source: CardInstance, lane = source.lane) {
  return unitsInLane(ctx.state.lanes[lane], otherSide(source.owner)).filter((unit) => unit.hp > 0);
}

function strike(rank: "LOWEST_HP" | "HIGHEST_HP", damage: number): Effect {
  return (ctx, source) => {
    const target = selectV3Unit(enemies(ctx, source), rank);
    if (target) ctx.direct(target.instanceId, damage);
  };
}

function healOther(ctx: V3Resolution, source: CardInstance, amount: number) {
  const target = selectV3Unit(others(ctx, source), "MOST_INJURED");
  if (target) ctx.heal(target.instanceId, amount);
}

function wardOther(rank: "OLDEST" | "LOWEST_HP", amount: number, includeSelf: "never" | "fallback" | "always" = "never"): Effect {
  return (ctx, source) => {
    if (includeSelf === "always") ctx.ward(source.instanceId, amount);
    const target = selectV3Unit(others(ctx, source), rank) ?? (includeSelf === "fallback" ? source : undefined);
    if (target) ctx.ward(target.instanceId, amount);
  };
}

function suppressNewEnemy(amount: number, ownWard = 0): Effect {
  return (ctx, source) => {
    if (ownWard) ctx.ward(source.instanceId, ownWard);
    const target = selectV3Unit(enemies(ctx, source).filter((unit) => isNewDeployment(unit, ctx.state.turn)), "HIGHEST_ATTACK");
    if (target) ctx.modifyAttack(target.instanceId, -amount);
  };
}

function combatBonus(amount: number, ...conditions: CombatCondition[]): V3AbilityHandlers {
  return { COMBAT_START: (snapshot, source) => conditions.every((condition) =>
    v3CombatCondition(snapshot, source, condition)) ? [{ targetId: source.instanceId, amount }] : [] };
}

function moveAndBuff(ctx: V3Resolution, source: CardInstance) {
  if (ctx.move(source.instanceId, "LOWER_ADJACENT_SCORE")) ctx.modifyAttack(source.instanceId, 1);
}

function drainHighest(amount: number, includeSelf: boolean): Effect {
  return (ctx, source) => {
    const target = selectV3Unit(enemies(ctx, source), "HIGHEST_HP");
    if (target) ctx.lifeDrain(source.instanceId, target.instanceId, amount, () =>
      selectV3Unit(includeSelf ? allies(ctx, source) : others(ctx, source), "MOST_INJURED")?.instanceId);
  };
}

function copyAttack(rank: V3UnitRank, friendly: boolean): Effect {
  return (ctx, source) => {
    const target = selectV3Unit(friendly ? others(ctx, source) : enemies(ctx, source), rank);
    if (target) ctx.copyAttack(source.instanceId, friendly ? printedUnitAttack(target) : target.attack, 5, target.instanceId);
  };
}

function retaliate(damage: number): V3AbilityHandlers {
  return { ON_DAMAGE_SURVIVED: (ctx, source) => ctx.overflow(source.owner, source.lane, damage) };
}

function drawIfAdjacent(friendly: boolean): Effect {
  return (ctx, source) => {
    const occupants = friendly ? allies : enemies;
    if (adjacentLanes(source.lane).some((lane) => occupants(ctx, source, lane).length > 0)) ctx.draw(source.owner);
  };
}

function reactivate(maxAttack: number, bonus = 0): Effect {
  return (ctx, source) => {
    const target = selectReactivationTarget(ctx.state, source, maxAttack);
    if (target) ctx.reactivate(source.instanceId, target.instanceId, bonus);
  };
}

export const healFormation: Effect = (ctx, source) => {
  ctx.healGroup(others(ctx, source).map((ally) => ally.instanceId), 1);
};

export const healFormationOrWard: Effect = (ctx, source) => {
  const formation = others(ctx, source);
  const healed = ctx.healGroup(formation.map((ally) => ally.instanceId), 1);
  if (healed.some(({ actualHpHealed }) => actualHpHealed > 0)) return;
  const oldest = selectV3Unit(formation, "OLDEST");
  if (oldest) ctx.ward(oldest.instanceId, 1);
};

export const shadowMuneiraEntry = suppressNewEnemy(1);

/** Faction-specific registrations grouped in balance-sheet order. */
export const V3_ABILITIES = {
  // C1 · Mythological leaders
  "TE-001:guardian:ability": { ON_DEPLOY: (ctx, source) => {
    const formation = allies(ctx, source).map((ally) => ally.instanceId);
    ctx.healGroup(formation, 1);
    for (const id of formation) ctx.shield(id);
  } },
  "TE-002:shadow:ability": { ON_DEPLOY: (ctx, source) => {
    ctx.directGroup(enemies(ctx, source).map(({ instanceId: targetId }) => ({ targetId, amount: 1 })));
  } },

  // C2 · Historical legends
  "TE-005:guardian:ability": { ON_DEPLOY: wardOther("OLDEST", 1, "fallback") },
  "TE-005:shadow:ability": { ON_DEPLOY: (ctx, source) => {
    const target = selectV3Unit(allies(ctx, source), "LOWEST_HP");
    if (target) ctx.ward(target.instanceId, 2);
  } },
  "TE-006:guardian:ability": combatBonus(2, "LOCATION_SCORE_LOWER"),
  "TE-006:shadow:ability": combatBonus(2, "AT_LEAST_TWO_ENEMIES_HERE"),
  "TE-004:guardian:ability": { ON_DEPLOY: strike("HIGHEST_HP", 2) },
  "TE-004:shadow:ability": { ON_DEPLOY: strike("LOWEST_HP", 2) },
  "TE-009:guardian:ability": { ON_DEPLOY: (ctx, source) => healOther(ctx, source, 2) },
  "TE-009:shadow:ability": { ON_DEPLOY: drainHighest(1, true) },

  // C3 · Football
  "TE-037:guardian:ability": { ON_DEPLOY: wardOther("OLDEST", 2, "always") },
  "TE-037:shadow:ability": { ON_DEPLOY: suppressNewEnemy(2, 2) },
  "TE-038:guardian:ability": { ON_DEPLOY: (ctx, source) => {
    const target = selectV3Unit(others(ctx, source), "MOST_INJURED");
    if (!target) return;
    ctx.heal(target.instanceId, 2);
    ctx.move(target.instanceId, "LOWER_ADJACENT_SCORE");
  } },
  "TE-038:shadow:ability": { ON_DEPLOY: (ctx, source) => healOther(ctx, source, Math.min(2, enemies(ctx, source).length)) },
  "TE-021:guardian:ability": combatBonus(2, "OTHER_ALLY_HERE"),
  "TE-021:shadow:ability": combatBonus(2, "AT_LEAST_TWO_ENEMIES_HERE"),
  "TE-039:guardian:ability": { ON_DEPLOY: moveAndBuff },
  "TE-039:shadow:ability": combatBonus(2, "ENEMIES_OUTNUMBER_ALL_ALLIES_HERE"),

  // C4 · Cricket
  "TE-018:guardian:ability": { ON_DEPLOY: (ctx, source) => {
    strike("HIGHEST_HP", 1)(ctx, source);
    if (livingUnit(ctx.state, source.instanceId)) healOther(ctx, source, 2);
  } },
  "TE-018:shadow:ability": { ON_DEPLOY: drainHighest(2, false) },
  "TE-020:guardian:ability": combatBonus(2, "NO_OTHER_ALLY_HERE"),
  "TE-020:shadow:ability": combatBonus(2, "EXACTLY_ONE_ENEMY_HERE"),
  "TE-040:guardian:ability": combatBonus(2, "AT_LEAST_TWO_ENEMIES_HERE"),
  "TE-040:shadow:ability": { ON_DEPLOY: strike("LOWEST_HP", 1) },
  "TE-041:guardian:ability": { ON_DEPLOY: wardOther("LOWEST_HP", 1, "always") },
  "TE-041:shadow:ability": { ON_DEPLOY: suppressNewEnemy(2, 1) },

  // C5 · Film and television
  "TE-022:guardian:ability": { ON_DEPLOY: copyAttack("HIGHEST_PRINTED_ATTACK", true) },
  "TE-022:shadow:ability": { ON_DEPLOY: copyAttack("HIGHEST_ATTACK", false) },
  "TE-024:guardian:ability": { ON_DEPLOY: wardOther("OLDEST", 2) },
  "TE-024:shadow:ability": { ON_DEPLOY: suppressNewEnemy(2) },
  "TE-042:guardian:ability": retaliate(2),
  "TE-042:shadow:ability": retaliate(3),
  "TE-043:guardian:ability": { ON_DEPLOY: (ctx, source) => {
    for (const lane of adjacentLanes(source.lane)) {
      const target = selectV3Unit(allies(ctx, source, lane), "MOST_INJURED");
      if (target) ctx.heal(target.instanceId, 2);
    }
  } },
  "TE-043:shadow:ability": { ON_DEPLOY: (ctx, source) => {
    for (const lane of adjacentLanes(source.lane)) {
      if (!livingUnit(ctx.state, source.instanceId)) break;
      const target = selectV3Unit(enemies(ctx, source, lane), "HIGHEST_HP");
      if (target) ctx.lifeDrain(source.instanceId, target.instanceId, 1, () =>
        selectV3Unit(allies(ctx, source, lane), "MOST_INJURED")?.instanceId);
    }
  } },
  "TE-044:guardian:ability": combatBonus(1, "ENEMY_PRESENT_HERE"),
  "TE-044:shadow:ability": combatBonus(2, "AT_LEAST_TWO_ENEMIES_HERE"),
  "TE-045:guardian:ability": { ON_DEPLOY: wardOther("LOWEST_HP", 2) },
  "TE-045:shadow:ability": { ON_DEPLOY: (ctx, source) => {
    const target = selectV3Unit(others(ctx, source), "LOWEST_HP");
    if (!target) return;
    ctx.reinforce(target.instanceId, 1);
    ctx.ward(target.instanceId, 1);
  } },
  "TE-046:guardian:ability": { ON_DEPLOY: drawIfAdjacent(true) },
  "TE-046:shadow:ability": { ON_DEPLOY: drawIfAdjacent(false) },
  "TE-047:guardian:ability": { END_OF_TURN: (ctx, source) => {
    if (others(ctx, source).length) ctx.countUse(source, "REINFORCEMENT_APPLIED", ctx.reinforce(source.instanceId, 1));
  } },
  "TE-047:shadow:ability": { END_OF_TURN: (ctx, source) => {
    const target = selectV3Unit(enemies(ctx, source), "LOWEST_HP");
    if (!target) return;
    const { damage } = ctx.lifeDrain(source.instanceId, target.instanceId, 1);
    ctx.countUse(source, "POSITIVE_HP_LOSS", damage.actualHpLost);
  } },
  "TE-048:guardian:ability": { ON_DEPLOY: (ctx, source) => ctx.summon(source.instanceId, source.lane) },
  "TE-048:shadow:ability": { ON_DEPLOY: (ctx, source) => {
    if (enemies(ctx, source).length) ctx.summon(source.instanceId, source.lane);
  } },

  // C6 · Public life
  "TE-049:guardian:ability": { ON_DEPLOY: (ctx, source) => {
    for (const lane of [0, 1, 2] as const) {
      if (lane === source.lane) continue;
      const target = selectV3Unit(allies(ctx, source, lane), "MOST_INJURED");
      if (target) ctx.heal(target.instanceId, 2);
    }
  } },
  "TE-049:shadow:ability": { ON_DEPLOY: (ctx, source) => {
    const losing = ([0, 1, 2] as const).filter((lane) =>
      laneHpTotal(ctx.state, source.owner, lane) < laneHpTotal(ctx.state, otherSide(source.owner), lane));
    for (const lane of losing) {
      const target = selectV3Unit(allies(ctx, source, lane), "MOST_INJURED");
      if (target) ctx.heal(target.instanceId, 2);
    }
  } },
  "TE-050:guardian:ability": { ON_DEPLOY: reactivate(2) },
  "TE-050:shadow:ability": { ON_DEPLOY: strike("LOWEST_HP", 1), ...combatBonus(1, "AT_LEAST_TWO_ENEMIES_HERE") },
  "TE-051:guardian:ability": { ON_DEPLOY: (ctx, source) => {
    const target = selectV3Unit(others(ctx, source), "LOWEST_HP");
    if (target) ctx.reinforce(target.instanceId, 1);
  } },
  "TE-051:shadow:ability": { ON_DEPLOY: wardOther("LOWEST_HP", 2, "fallback") },

  // C7 · Music and dance
  "TE-017:guardian:ability": { ON_DEPLOY: healFormationOrWard },
  "TE-017:shadow:ability": { ON_DEPLOY: reactivate(Infinity, 1) },
  "TE-052:guardian:ability": combatBonus(3, "AT_LEAST_TWO_OTHER_ALLIES_HERE"),
  "TE-052:shadow:ability": combatBonus(2, "ENEMIES_OUTNUMBER_ALL_ALLIES_HERE"),
  "TE-053:guardian:ability": { ON_DEPLOY: (ctx, source) => {
    ctx.ward(source.instanceId, 1);
    const target = selectV3Unit(others(ctx, source), "LOWEST_HP");
    if (target) ctx.ward(target.instanceId, 2);
  } },
  "TE-053:shadow:ability": { COMBAT_START: (snapshot, source) => snapshot
    .filter((unit) => unit.eligible && unit.lane === source.lane && unit.owner !== source.owner)
    .map(({ instanceId: targetId }) => ({ targetId, amount: -1 })) },
  "TE-054:guardian:ability": { ON_DEPLOY: moveAndBuff },
  "TE-054:shadow:ability": { ON_DEPLOY: (ctx, source) => {
    ctx.move(source.instanceId, "LOWER_ADJACENT_SCORE");
    healOther(ctx, source, 2);
  } },

  // C8 · Digital creators
  "TE-031:guardian:ability": { ON_DEPLOY: (ctx, source) => {
    const target = selectV3Unit(others(ctx, source), "MOST_INJURED");
    if (!target) return;
    ctx.reinforce(target.instanceId, 1);
    ctx.heal(target.instanceId, 2);
  } },
  "TE-031:shadow:ability": { ON_DEPLOY: (ctx, source) => {
    const target = selectV3Unit(enemies(ctx, source), "LOWEST_HP");
    if (target && ctx.direct(target.instanceId, 1).actualHpLost > 0 && livingUnit(ctx.state, source.instanceId)) {
      healOther(ctx, source, 2);
    }
  } },
  "TE-029:guardian:ability": { ON_DEPLOY: (ctx, source) => {
    if (ctx.move(source.instanceId, "LOWER_ADJACENT_SCORE")) ctx.reinforce(source.instanceId, 1);
  } },
  "TE-029:shadow:ability": { ON_DEPLOY: (ctx, source) => ctx.move(source.instanceId, "LOWER_ADJACENT_ENEMY_SCORE") },
  "TE-027:guardian:ability": { ON_DEPLOY: (ctx, source) => ctx.draw(source.owner) },
  "TE-027:shadow:ability": { ON_DEPLOY: (ctx, source) => {
    if (!others(ctx, source).length) ctx.draw(source.owner);
  } },
  "TE-028:guardian:ability": { ON_DEPLOY: wardOther("OLDEST", 2, "fallback") },
  "TE-028:shadow:ability": { ON_DEPLOY: shadowMuneiraEntry },
  "TE-032:guardian:ability": { ON_DEPLOY: suppressNewEnemy(2) },
  "TE-032:shadow:ability": { ON_DEPLOY: strike("LOWEST_HP", 1) },
  "TE-033:guardian:ability": { ON_DEPLOY: (ctx, source) => {
    if (!enemies(ctx, source).length) return;
    const target = selectV3Unit(others(ctx, source), "LOWEST_HP");
    if (target) ctx.reinforce(target.instanceId, 1);
  } },
  "TE-033:shadow:ability": combatBonus(2, "OTHER_ALLY_HERE", "ENEMY_PRESENT_HERE"),
} satisfies V3AbilityRegistry;
