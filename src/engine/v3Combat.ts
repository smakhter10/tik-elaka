import { getV3CardDefinition } from "../data/combatV3";
import type {
  CardInstance, Condition, GameEvent, LaneIndex, MatchState, Side, V3AbilityId, V3EventDetails,
} from "./types";
import {
  addAttack, addMaxAndCurrentHp, allUnits, drawCards, healUnit, pushEvent, SIDES, summonEcho,
  unitLabel, withPresentationOrigin,
} from "./helpers";
import {
  adjacentLanes, copyV3Attack, countV3Use, eligibleForV3Attack, grantV3Protection, hasV3Uses,
  isNewDeployment, livingUnit, reactivateUnit,
} from "./v3Actions";
import { V3DamageBatch, type DirectHit } from "./v3Damage";
import { v3Target } from "./v3Rules";
import { chooseMoveDestination, moveUnitToLane, type MoveMode } from "./movement";

export type V3Combatant = Readonly<Pick<CardInstance, "instanceId" | "owner" | "lane" | "attack" |
  "hp" | "maxHp" | "deploymentSequence" | "deploymentTurn" | "origin" | "variantId"> & { eligible: boolean }>;
type Stage = "ON_DEPLOY" | "END_OF_TURN" | "ON_DAMAGE_SURVIVED";
type AbilityHandler = (context: V3Resolution, source: CardInstance) => void;
type Modifier = { readonly targetId: string; readonly amount: number };
export interface V3AbilityHandlers {
  ON_DEPLOY?: AbilityHandler;
  END_OF_TURN?: AbilityHandler;
  ON_DAMAGE_SURVIVED?: AbilityHandler;
  COMBAT_START?: (snapshot: readonly V3Combatant[], source: V3Combatant) => readonly Modifier[];
}

/** Registrations are passed into the resolver, separate from serializable match state. */
export type V3AbilityRegistry = Readonly<Partial<Record<V3AbilityId, V3AbilityHandlers>>>;

export function v3CombatCondition(
  snapshot: readonly V3Combatant[], source: V3Combatant,
  condition: Condition["type"] | "EXACTLY_ONE_ENEMY_HERE",
): boolean {
  const here = snapshot.filter((unit) => unit.lane === source.lane);
  const allies = here.filter((unit) => unit.owner === source.owner);
  const enemies = here.filter((unit) => unit.owner !== source.owner);
  switch (condition) {
    case "ENEMIES_OUTNUMBER_ALL_ALLIES_HERE": return enemies.length > allies.length;
    case "NO_OTHER_ALLY_HERE": return allies.length === 1;
    case "OTHER_ALLY_HERE": return allies.length > 1;
    case "LOCATION_SCORE_LOWER": return allies.reduce((hp, unit) => hp + unit.hp, 0) <
      enemies.reduce((hp, unit) => hp + unit.hp, 0);
    case "ENEMY_PRESENT_HERE": return enemies.length > 0;
    case "EXACTLY_ONE_ENEMY_HERE": return enemies.length === 1;
    case "AT_LEAST_TWO_ENEMIES_HERE": return enemies.length >= 2;
    case "AT_LEAST_TWO_OTHER_ALLIES_HERE": return allies.length >= 3;
    case "ALLY_AT_ADJACENT": return snapshot.some((unit) => unit.owner === source.owner &&
      adjacentLanes(source.lane).includes(unit.lane));
  }
}

function definition(unit: CardInstance) {
  return unit.definitionId ? getV3CardDefinition(unit.definitionId, unit.owner) : undefined;
}

function abilitySource(unit: CardInstance, abilityId?: V3AbilityId): V3EventDetails {
  return { sourceId: unit.instanceId, sourceVariantId: unit.variantId, sourceFaction: unit.owner,
    sourceLane: unit.lane, abilityId };
}

/** Holds the synchronous reaction queue for one resolveNext step. */
export class V3Resolution {
  private readonly reactions: Array<{ id: string; order: number; batchId: number }> = [];
  private active?: { source: CardInstance; abilityId: V3AbilityId };
  private reactionsExecuted = 0;

  constructor(
    readonly state: MatchState,
    readonly events: GameEvent[],
    private readonly registry: V3AbilityRegistry = {},
  ) {}

  private origin() {
    const source = this.active && livingUnit(this.state, this.active.source.instanceId);
    return this.active && abilitySource(source ?? this.active.source, this.active.abilityId);
  }

  runAbility(stage: Stage, source: CardInstance, batchId?: number): void {
    if (!livingUnit(this.state, source.instanceId)) return;
    const ability = definition(source)?.ability;
    if (!ability || !ability.timings.includes(stage)) return;
    const handler = this.registry[ability.id]?.[stage];
    if (!handler || (stage !== "ON_DAMAGE_SURVIVED" && !hasV3Uses(source, ability))) return;
    const event = pushEvent(this.state, this.events, {
      type: "ABILITY_TRIGGERED", sourceId: source.instanceId, actor: source.owner,
      message: `${unitLabel(source)}'s ${ability.name} triggered`,
      data: { trigger: stage, ability: ability.name, lane: source.lane },
      v3: { ...abilitySource(source, ability.id), batchId },
    });
    const prior = this.active;
    this.active = { source, abilityId: ability.id };
    try {
      withPresentationOrigin(this.events, { activation: event.id, copiedFrom: undefined }, () => handler(this, source));
    } finally {
      this.active = prior;
    }
  }

  private finishDamage(batch: V3DamageBatch) {
    for (const id of batch.commit()) {
      const unit = livingUnit(this.state, id);
      const ability = unit && definition(unit)?.ability;
      if (!unit?.combat || !ability?.timings.includes("ON_DAMAGE_SURVIVED") ||
          !this.registry[ability.id]?.ON_DAMAGE_SURVIVED ||
          unit.combat.oncePerMatchFlags[ability.id] || !hasV3Uses(unit, ability)) continue;
      unit.combat.oncePerMatchFlags[ability.id] = true;
      countV3Use(unit, ability, "REACTION_QUEUED", 1);
      this.reactions.push({ id, order: unit.deploymentSequence, batchId: batch.id });
    }
    while (this.reactions.length) {
      this.reactions.sort((a, b) => a.order - b.order);
      const { id, batchId } = this.reactions.shift()!;
      const unit = livingUnit(this.state, id);
      if (!unit) continue;
      // Once-per-instance guards legal chains. Bound invalid future registrations too.
      if (++this.reactionsExecuted > 256) throw new Error("Combat V3 reaction chain exceeded its safety limit");
      this.runAbility("ON_DAMAGE_SURVIVED", unit, batchId);
    }
  }

  private damageBatch(cause: "damage" | "overflow" | "location", sourceId?: string) {
    const source = cause === "location" ? undefined
      : sourceId ? livingUnit(this.state, sourceId) : this.active?.source;
    return new V3DamageBatch(this.state, this.events, cause, source && {
      id: source.instanceId, side: source.owner, metadata: abilitySource(source,
        source.instanceId === this.active?.source.instanceId ? this.active.abilityId : undefined),
    });
  }

  directGroup(hits: readonly DirectHit[], cause: "damage" | "location" = "damage", sourceId?: string) {
    const batch = this.damageBatch(cause, sourceId);
    const results = batch.directGroup(hits);
    this.finishDamage(batch);
    return results;
  }

  direct(targetId: string, amount: number, sourceId?: string) {
    return this.directGroup([{ targetId, amount }], "damage", sourceId)[0]!;
  }

  overflow(side: Side, lane: LaneIndex, amount: number) {
    const batch = this.damageBatch("overflow");
    const result = batch.overflow(side, lane, amount);
    this.finishDamage(batch);
    return result;
  }

  heal(targetId: string, amount: number) {
    const target = livingUnit(this.state, targetId);
    return target ? healUnit(this.state, this.events, target, amount, this.origin()) : 0;
  }

  healGroup(targetIds: readonly string[], amount: number) {
    return [...new Set(targetIds)].map((id) => ({ id, actualHpHealed: this.heal(id, amount) }));
  }

  reinforce(targetId: string, amount: number): number {
    const target = livingUnit(this.state, targetId);
    if (!target || amount <= 0) return 0;
    addMaxAndCurrentHp(this.state, this.events, target, amount, this.origin());
    return amount;
  }

  lifeDrain(
    sourceId: string, damageTargetId: string, amount: number,
    chooseHealingTarget: () => string | undefined = () => sourceId,
  ) {
    const source = livingUnit(this.state, sourceId);
    if (!source) return {
      damage: { incoming: 0, actualHpLost: 0, prevented: 0, unused: 0, overkill: 0 }, actualHpHealed: 0,
    };
    const enemy = livingUnit(this.state, damageTargetId);
    const drainFrom = enemy && { instanceId: enemy.instanceId, lane: enemy.lane, slot: enemy.slot, side: enemy.owner };
    const damage = this.direct(damageTargetId, amount, sourceId);
    const targetId = damage.actualHpLost > 0 && livingUnit(this.state, sourceId)
      ? chooseHealingTarget() : undefined;
    const target = targetId ? livingUnit(this.state, targetId) : undefined;
    return {
      damage,
      actualHpHealed: target?.owner === source.owner
        ? healUnit(this.state, this.events, target, damage.actualHpLost, {
          ...(this.origin() ?? abilitySource(source)), drainFrom,
        }) : 0,
    };
  }

  reactivate(sourceId: string, targetId: string, bonus = 0) {
    return reactivateUnit(this.state, this.events, sourceId, targetId, this.origin(), bonus);
  }

  shield(targetId: string) {
    return grantV3Protection(this.state, this.events, targetId, "SHIELD", 1, this.origin());
  }

  ward(targetId: string, amount: number) {
    return grantV3Protection(this.state, this.events, targetId, "WARD", amount, this.origin());
  }

  modifyAttack(targetId: string, amount: number) {
    const target = livingUnit(this.state, targetId);
    return target ? addAttack(this.state, this.events, target, amount, "effect", this.origin()) : 0;
  }

  copyAttack(targetId: string, value: number, cap: number, copiedFromId?: string) {
    return copyV3Attack(this.state, this.events, targetId, value, cap, { ...this.origin(), copiedFromId });
  }

  countUse(source: CardInstance, reason: "REINFORCEMENT_APPLIED" | "POSITIVE_HP_LOSS", actualAmount: number) {
    const ability = definition(source)?.ability;
    return !!ability && countV3Use(source, ability, reason, actualAmount);
  }

  summon(sourceId: string, lane: LaneIndex) {
    const source = livingUnit(this.state, sourceId);
    return source ? summonEcho(this.state, this.events, source.owner, lane, sourceId, undefined, this.origin()) : null;
  }

  draw(side: Side) {
    return drawCards(this.state, this.events, side, 1, this.origin());
  }

  move(targetId: string, mode: MoveMode) {
    const target = livingUnit(this.state, targetId);
    if (!target) return false;
    const destination = chooseMoveDestination(this.state, target, mode);
    return destination !== null && moveUnitToLane(this.state, this.events, target, destination, { origin: this.origin() });
  }

  basicCombat(): void {
    const { state, events } = this;
    const units = allUnits(state).filter((unit) => unit.hp > 0).sort((a, b) => a.deploymentSequence - b.deploymentSequence);
    const snapshot = Object.freeze(units.map((unit): V3Combatant => Object.freeze({
      instanceId: unit.instanceId, owner: unit.owner, lane: unit.lane, attack: unit.attack, hp: unit.hp,
      maxHp: unit.maxHp, deploymentSequence: unit.deploymentSequence, deploymentTurn: unit.deploymentTurn,
      origin: unit.origin, variantId: unit.variantId, eligible: eligibleForV3Attack(unit, state.turn),
    })));
    const unitsById = new Map(units.map((unit) => [unit.instanceId, unit]));
    const modifiers = snapshot.flatMap((source) => {
      const unit = unitsById.get(source.instanceId)!;
      if (!source.eligible || !isNewDeployment(unit, state.turn)) return [];
      const ability = definition(unit)?.ability;
      if (!ability?.timings.includes("COMBAT_START")) return [];
      const changes = this.registry[ability.id]?.COMBAT_START?.(snapshot, source) ?? [];
      return changes.length ? [{ unit, ability, changes }] : [];
    });
    for (const { unit, ability, changes } of modifiers) {
      const origin = abilitySource(unit, ability.id);
      const event = pushEvent(state, events, {
        type: "ABILITY_TRIGGERED", actor: unit.owner, sourceId: unit.instanceId,
        message: `${unitLabel(unit)}'s ${ability.name} triggered`,
        data: { trigger: "COMBAT", ability: ability.name, lane: unit.lane }, v3: origin,
      });
      withPresentationOrigin(events, { activation: event.id, copiedFrom: undefined }, () => {
        for (const change of changes) {
          const target = unitsById.get(change.targetId);
          if (target) addAttack(state, events, target, change.amount, "combat-bonus", origin);
        }
      });
    }

    const batch = new V3DamageBatch(state, events, "basic-combat");
    for (const lane of [0, 1, 2] as const) for (const side of SIDES) {
      const attackers = snapshot.filter((unit) => unit.lane === lane && unit.owner === side && unit.eligible);
      if (!attackers.length) continue;
      const amount = attackers.reduce((sum, unit) => sum + unitsById.get(unit.instanceId)!.attack, 0);
      const targetIds = snapshot.filter((unit) => unit.lane === lane && unit.owner !== side)
        .map((unit) => unit.instanceId);
      const result = batch.overflow(side, lane, amount);
      pushEvent(state, events, {
        type: "ATTACK_POOL", actor: side, message: `${side} basic Attack pool: ${amount}`,
        data: { lane, amount, attackerSide: side, defenderSide: side === "GUARDIAN" ? "SHADOW" : "GUARDIAN",
          attackerIds: attackers.map((unit) => unit.instanceId),
          effectiveAttacks: attackers.map((unit) => unitsById.get(unit.instanceId)!.attack),
          targetIds, prevented: result.prevented, discarded: result.overkill + result.unused },
        v3: { batchId: batch.id, damage: result },
      });
    }
    for (const candidate of snapshot) {
      const unit = unitsById.get(candidate.instanceId)!;
      if (candidate.eligible && unit.combat) unit.combat.normalAttackUsedThisTurn = true;
    }
    this.finishDamage(batch);
  }
}
