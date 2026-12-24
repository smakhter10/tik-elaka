import type {
  AbilityDefinition,
  CardInstance,
  Condition,
  Effect,
  GameEvent,
  LaneIndex,
  MatchState,
  Side,
} from "./types";
import {
  addAttack,
  addMaxAndCurrentHp,
  drawCards,
  findUnit,
  getCardDef,
  healUnit,
  otherSide,
  printedAttack,
  pushEvent,
  resolveTargets,
  setAttack,
  summonEcho,
  unitLabel,
  unitsInLane,
  withPresentationOrigin,
} from "./helpers";
import { applyOverflowAttack, dealDamage } from "./combat";
import { chooseMoveDestination, moveUnitToLane } from "./movement";

export interface AbilityContext {
  side: Side;
  source: CardInstance;
  /** The lane where the source was when the ability began ("here"). */
  lane: LaneIndex;
}

export function evaluateCondition(
  state: MatchState,
  ctx: AbilityContext,
  condition: Condition,
): boolean {
  const lane = state.lanes[ctx.lane];
  const enemies = unitsInLane(lane, otherSide(ctx.side));
  const otherAllies = unitsInLane(lane, ctx.side).filter(
    (u) => u.instanceId !== ctx.source.instanceId,
  );
  switch (condition.type) {
    case "ENEMIES_OUTNUMBER_ALL_ALLIES_HERE":
      return enemies.length > unitsInLane(lane, ctx.side).length;
    case "NO_OTHER_ALLY_HERE":
      return otherAllies.length === 0;
    case "OTHER_ALLY_HERE":
      return otherAllies.length > 0;
    case "LOCATION_SCORE_LOWER":
      return (
        unitsInLane(lane, ctx.side).reduce((sum, u) => sum + u.hp, 0) <
        enemies.reduce((sum, u) => sum + u.hp, 0)
      );
    case "ENEMY_PRESENT_HERE":
      return enemies.length > 0;
    case "AT_LEAST_TWO_ENEMIES_HERE":
      return enemies.length >= 2;
    case "AT_LEAST_TWO_OTHER_ALLIES_HERE":
      return otherAllies.length >= 2;
    case "ALLY_AT_ADJACENT": {
      for (const adj of [ctx.lane - 1, ctx.lane + 1]) {
        if (adj < 0 || adj > 2) continue;
        if (unitsInLane(state.lanes[adj as LaneIndex], ctx.side).length > 0) {
          return true;
        }
      }
      return false;
    }
    default:
      return false;
  }
}

function triggerDamageReaction(
  state: MatchState,
  events: GameEvent[],
  unit: CardInstance,
): void {
  const def = getCardDef(unit);
  if (!def) return;
  if (def.ability.trigger !== "ON_DAMAGE_SURVIVED") return;
  if (unit.flags["reactionUsed"]) return;
  const found = findUnit(state, unit.instanceId);
  if (!found) return;
  unit.flags["reactionUsed"] = true;
  activateAbility(state, events, { side: unit.owner, source: unit, lane: found.lane.lane }, def.ability);
}

export function activateAbility(state: MatchState, events: GameEvent[], ctx: AbilityContext, ability: AbilityDefinition) {
  const activation = pushEvent(state, events, {
    type: "ABILITY_TRIGGERED",
    actor: ctx.side,
    sourceId: ctx.source.instanceId,
    message: abilityTriggerMessage(ctx.source),
    data: { ability: ability.name, trigger: ability.trigger },
  });
  withPresentationOrigin(events, { activation: activation.id, copiedFrom: undefined }, () =>
    applyEffectList(state, events, ctx, ability.effects));
}

/** Run surviving, unused reactions in deployment order. */
export function triggerDamageReactions(
  state: MatchState,
  events: GameEvent[],
  units: CardInstance[],
): void {
  const seen = new Set<string>();
  const ordered = units
    .filter((u) => {
      if (seen.has(u.instanceId)) return false;
      seen.add(u.instanceId);
      return true;
    })
    .slice()
    .sort((a, b) => a.deploymentSequence - b.deploymentSequence);
  for (const candidate of ordered) {
    const found = findUnit(state, candidate.instanceId);
    if (!found) continue;
    triggerDamageReaction(state, events, found.unit);
  }
}

export function applyEffectList(
  state: MatchState,
  events: GameEvent[],
  ctx: AbilityContext,
  effects: Effect[],
): void {
  for (const effect of effects) {
    applyEffect(state, events, ctx, effect);
  }
}

export function applyEffect(
  state: MatchState,
  events: GameEvent[],
  ctx: AbilityContext,
  effect: Effect,
): void {
  switch (effect.type) {
    case "ADD_POWER": {
      for (const t of resolveTargets(state, ctx.side, ctx.source, ctx.lane, effect.target)) {
        addAttack(state, events, t, effect.value, "ability");
      }
      return;
    }
    case "REDUCE_POWER": {
      for (const t of resolveTargets(state, ctx.side, ctx.source, ctx.lane, effect.target)) {
        addAttack(state, events, t, -effect.value, "ability");
      }
      return;
    }
    case "DAMAGE": {
      for (const t of resolveTargets(state, ctx.side, ctx.source, ctx.lane, effect.target)) {
        const res = dealDamage(state, events, t, effect.value, ctx.side);
        if (res.survived && res.dealt > 0) {
          triggerDamageReactions(state, events, [t]);
        }
      }
      return;
    }
    case "HEAL": {
      for (const t of resolveTargets(state, ctx.side, ctx.source, ctx.lane, effect.target)) {
        healUnit(state, events, t, effect.value);
      }
      return;
    }
    case "ADD_MAX_AND_CURRENT_HP": {
      for (const t of resolveTargets(state, ctx.side, ctx.source, ctx.lane, effect.target)) {
        addMaxAndCurrentHp(state, events, t, effect.value);
      }
      return;
    }
    case "ADD_MAX_AND_CURRENT_HP_CAPPED": {
      for (const t of resolveTargets(state, ctx.side, ctx.source, ctx.lane, effect.target)) {
        const current = Number(t.flags[effect.flagKey] ?? 0);
        const allowed = Math.min(effect.value, effect.cap - current);
        if (allowed > 0) {
          addMaxAndCurrentHp(state, events, t, allowed);
          t.flags[effect.flagKey] = current + allowed;
        }
      }
      return;
    }
    case "ADD_MAX_HP_AND_HEAL": {
      // §7: max-HP gain is not ordinary healing and works on full-health units;
      // the linked heal restores actual missing HP afterwards.
      for (const t of resolveTargets(state, ctx.side, ctx.source, ctx.lane, effect.target)) {
        addMaxAndCurrentHp(state, events, t, effect.maxHp);
        healUnit(state, events, t, effect.heal);
      }
      return;
    }
    case "DRAW": {
      drawCards(state, events, ctx.side, effect.value);
      return;
    }
    case "SUMMON_TOKEN": {
      for (let i = 0; i < effect.count; i++) {
        if (!summonEcho(state, events, ctx.side, ctx.lane, ctx.source.instanceId, { attack: effect.power, hp: effect.hp })) break;
      }
      return;
    }
    case "MOVE": {
      const targets = resolveTargets(state, ctx.side, ctx.source, ctx.lane, effect.target);
      for (const t of targets) {
        const dest = chooseMoveDestination(state, t, effect.mode);
        if (dest === null) continue;
        moveUnitToLane(state, events, t, dest, {
          gainPowerIfMoved: effect.gainPowerIfMoved,
        });
      }
      return;
    }
    case "CONDITIONAL": {
      if (evaluateCondition(state, ctx, effect.condition)) {
        applyEffectList(state, events, ctx, effect.then);
      }
      return;
    }
    case "COPY_STRONGEST_ENEMY_POWER": {
      const enemies = unitsInLane(state.lanes[ctx.lane], otherSide(ctx.side));
      if (enemies.length === 0) return;
      let strongest = enemies[0] as CardInstance;
      for (const e of enemies) {
        if (
          e.attack > strongest.attack ||
          (e.attack === strongest.attack &&
            e.deploymentSequence < strongest.deploymentSequence)
        ) {
          strongest = e;
        }
      }
      const targetAttack = Math.min(strongest.attack, effect.max);
      if (targetAttack > ctx.source.attack) {
        withPresentationOrigin(events, { copiedFrom: strongest.instanceId }, () =>
          setAttack(state, events, ctx.source, targetAttack, "Reflection Curse"));
      }
      return;
    }
    case "COPY_PRINTED_POWER_STRONGEST_OTHER_ALLY": {
      const others = unitsInLane(state.lanes[ctx.lane], ctx.side).filter(
        (u) => u.instanceId !== ctx.source.instanceId,
      );
      if (others.length === 0) return;
      let strongest = others[0] as CardInstance;
      for (const e of others) {
        if (
          printedAttack(e) > printedAttack(strongest) ||
          (printedAttack(e) === printedAttack(strongest) &&
            e.deploymentSequence < strongest.deploymentSequence)
        ) {
          strongest = e;
        }
      }
      const base = printedAttack(strongest);
      if (base > ctx.source.attack) {
        withPresentationOrigin(events, { copiedFrom: strongest.instanceId }, () =>
          setAttack(state, events, ctx.source, base, "Many Faces"));
      }
      return;
    }
    case "REDUCE_POWER_AND_DAMAGE": {
      for (const t of resolveTargets(state, ctx.side, ctx.source, ctx.lane, effect.target)) {
        addAttack(state, events, t, -effect.power, "River Cutter");
        const res = dealDamage(state, events, t, effect.damage, ctx.side);
        if (res.survived && res.dealt > 0) {
          triggerDamageReactions(state, events, [t]);
        }
      }
      return;
    }
    case "OVERFLOW_DAMAGE": {
      // Combat V2 §7 (Nishor's Second Act): a fixed overflow event at the
      // reacting unit's current lane, independent of its printed Attack.
      applyOverflowAttack(state, events, ctx.side, ctx.lane, effect.value);
      return;
    }
    default: {
      // Exhaustiveness guard.
      const _never: never = effect;
      void _never;
    }
  }
}

/** Label used in ability-triggered log lines. */
export function abilityTriggerMessage(unit: CardInstance): string {
  const def = getCardDef(unit);
  if (!def) return `${unitLabel(unit)} ability triggered`;
  return `${def.name}'s ${def.ability.name} triggered`;
}
