import { getCardDefinition } from "../data/index";
import { getFactionCardDefinition, getV3CardDefinition } from "../data/combatV3";
import type { CardInstance, MatchState, Side, V3CombatState, V3EventDetails } from "./types";

export const V3_RULE_VERSION = "3.1";

export function usesV3(state: MatchState): boolean {
  return state.ruleVersion === V3_RULE_VERSION;
}

export function printedDefinition(state: MatchState, identity: string, side: Side) {
  return getFactionCardDefinition(identity, side, usesV3(state) ? "V3" : undefined);
}

export function printedUnitAttack(unit: CardInstance): number {
  if (!unit.definitionId) return 0;
  return (unit.combat ? getV3CardDefinition(unit.definitionId, unit.owner)
    : getCardDefinition(unit.definitionId))?.attack ?? 0;
}

export function v3RawAttack(unit: CardInstance, turn: number): number {
  const combat = unit.combat;
  if (!combat) return unit.attack;
  const baseline = combat.attackBaseline && combat.attackBaseline.expiresAtTurnEnd >= turn
    ? combat.attackBaseline.value : printedUnitAttack(unit);
  return baseline + combat.attackModifiers.reduce((sum, part) =>
    sum + (part.expiresAtTurnEnd >= turn ? part.amount : 0), 0);
}

export function newV3CombatState(): V3CombatState {
  return {
    reactivatedThisTurn: false, normalAttackUsedThisTurn: false, attackModifiers: [],
    oncePerMatchFlags: {}, abilityUses: {},
  };
}

export function v3Target(unit: CardInstance): V3EventDetails {
  return { targetVariantId: unit.variantId, targetFaction: unit.owner, targetLane: unit.lane };
}
