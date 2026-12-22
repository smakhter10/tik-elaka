import type {
  CardInstance,
  Condition,
  Effect,
  GameEvent,
  LaneIndex,
  MatchState,
  Side,
} from "./types";
import {
  addMaxAndCurrentHp,
  addPower,
  availableSlots,
  drawCards,
  findUnit,
  firstFreeSlot,
  getCardDef,
  healUnit,
  laneBaseScore,
  nextInstanceId,
  otherSide,
  printedPower,
  pushEvent,
  resolveTargets,
  setPower,
  unitLabel,
  unitsInLane,
} from "./helpers";
import { dealDamage } from "./combat";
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
    case "FEWER_ALLIES_HERE_THAN_ENEMIES":
      return otherAllies.length < enemies.length;
    case "NO_OTHER_ALLY_HERE":
      return otherAllies.length === 0;
    case "OTHER_ALLY_HERE":
      return otherAllies.length > 0;
    case "LOCATION_SCORE_LOWER":
      return (
        laneBaseScore(state, ctx.side, ctx.lane) <
        laneBaseScore(state, otherSide(ctx.side), ctx.lane)
      );
    case "ENEMY_PRESENT_HERE":
      return enemies.length > 0;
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
  pushEvent(state, events, {
    type: "ABILITY_TRIGGERED",
    actor: unit.owner,
    sourceId: unit.instanceId,
    message: `${def.name}'s ${def.ability.name} triggered`,
    data: { ability: def.ability.name, trigger: def.ability.trigger },
  });
  applyEffectList(
    state,
    events,
    { side: unit.owner, source: unit, lane: found.lane.lane },
    def.ability.effects,
  );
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
        addPower(state, events, t, effect.value, "ability");
      }
      return;
    }
    case "ADD_POWER_CAPPED": {
      for (const t of resolveTargets(state, ctx.side, ctx.source, ctx.lane, effect.target)) {
        const current = Number(t.flags[effect.flagKey] ?? 0);
        const allowed = Math.min(effect.value, effect.cap - current);
        if (allowed > 0) {
          const gained = addPower(state, events, t, allowed, "ability");
          t.flags[effect.flagKey] = current + gained;
        }
      }
      return;
    }
    case "REDUCE_POWER": {
      for (const t of resolveTargets(state, ctx.side, ctx.source, ctx.lane, effect.target)) {
        addPower(state, events, t, -effect.value, "ability");
      }
      return;
    }
    case "DAMAGE": {
      for (const t of resolveTargets(state, ctx.side, ctx.source, ctx.lane, effect.target)) {
        const res = dealDamage(state, events, t, effect.value, ctx.side);
        if (res.survived && res.dealt > 0) {
          triggerDamageReaction(state, events, t);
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
    case "DRAW": {
      drawCards(state, events, ctx.side, effect.value);
      return;
    }
    case "SUMMON_TOKEN": {
      for (let i = 0; i < effect.count; i++) {
        if (availableSlots(state, ctx.side, ctx.lane) <= 0) break;
        const laneState = state.lanes[ctx.lane];
        const slot = firstFreeSlot(laneState, ctx.side);
        if (slot < 0) break;
        const token: CardInstance = {
          instanceId: nextInstanceId(state),
          definitionId: null,
          owner: ctx.side,
          lane: ctx.lane,
          slot,
          deploymentSequence: state.nextDeploymentSequence++,
          power: effect.power,
          hp: effect.hp,
          maxHp: effect.hp,
          flags: {},
        };
        laneState.units[ctx.side][slot] = token;
        pushEvent(state, events, {
          type: "TOKEN_SUMMONED",
          actor: ctx.side,
          sourceId: ctx.source.instanceId,
          targetIds: [token.instanceId],
          message: `A blank Echo token (${effect.power}/${effect.hp}) was summoned`,
          data: { lane: ctx.lane },
        });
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
          e.power > strongest.power ||
          (e.power === strongest.power &&
            e.deploymentSequence < strongest.deploymentSequence)
        ) {
          strongest = e;
        }
      }
      const targetPower = Math.min(strongest.power, effect.max);
      if (targetPower > ctx.source.power) {
        setPower(state, events, ctx.source, targetPower, "Reflection Curse");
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
          e.power > strongest.power ||
          (e.power === strongest.power &&
            e.deploymentSequence < strongest.deploymentSequence)
        ) {
          strongest = e;
        }
      }
      const base = printedPower(strongest);
      if (base > ctx.source.power) {
        setPower(state, events, ctx.source, base, "Many Faces");
      }
      return;
    }
    case "GAIN_POWER_PER_OTHER_ALLY": {
      const others = unitsInLane(state.lanes[ctx.lane], ctx.side).filter(
        (u) => u.instanceId !== ctx.source.instanceId,
      );
      const gain = Math.min(others.length, effect.max);
      if (gain > 0) addPower(state, events, ctx.source, gain, "Beat Surge");
      return;
    }
    case "REDUCE_POWER_AND_DAMAGE": {
      for (const t of resolveTargets(state, ctx.side, ctx.source, ctx.lane, effect.target)) {
        addPower(state, events, t, -effect.power, "River Cutter");
        const res = dealDamage(state, events, t, effect.damage, ctx.side);
        if (res.survived && res.dealt > 0) {
          triggerDamageReaction(state, events, t);
        }
      }
      return;
    }
    case "HEAL_AND_BUFF": {
      for (const t of resolveTargets(state, ctx.side, ctx.source, ctx.lane, effect.target)) {
        healUnit(state, events, t, effect.heal);
        addPower(state, events, t, effect.power, "ability");
      }
      return;
    }
    case "NAHID_RALLY": {
      const others = unitsInLane(state.lanes[ctx.lane], ctx.side).filter(
        (u) => u.instanceId !== ctx.source.instanceId,
      );
      for (const t of others) {
        addPower(state, events, t, 1, "Gathering Call");
      }
      if (others.length >= 2) {
        addPower(state, events, ctx.source, 1, "Gathering Call");
      }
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
