import type { CardInstance, GameEvent, LaneIndex, MatchState, Side, V3AbilityDefinition, V3EventDetails } from "./types";
import { addAttack, allUnits, findUnit, laneHpTotal, pushEvent, unitLabel, unitsInLane } from "./helpers";
import { printedUnitAttack, v3RawAttack, v3Target } from "./v3Rules";

export function livingUnit(state: MatchState, id: string): CardInstance | undefined {
  const unit = findUnit(state, id)?.unit;
  return unit && unit.hp > 0 ? unit : undefined;
}

export function isNewDeployment(unit: CardInstance, turn: number): boolean {
  return unit.hp > 0 && unit.origin === "HAND" && unit.deploymentTurn === turn;
}

export function isPriorDeployment(unit: CardInstance, turn: number): boolean {
  return unit.hp > 0 && unit.origin === "HAND" && unit.deploymentTurn < turn;
}

export function eligibleForV3Attack(unit: CardInstance, turn: number): boolean {
  return unit.hp > 0 && unit.origin === "HAND" && !unit.combat?.normalAttackUsedThisTurn &&
    (isNewDeployment(unit, turn) || unit.combat?.reactivatedThisTurn === true);
}

function canReactivate(unit: CardInstance, turn: number): boolean {
  return isPriorDeployment(unit, turn) && !!unit.combat &&
    !unit.combat.reactivatedThisTurn && !unit.combat.normalAttackUsedThisTurn;
}

export type V3UnitRank = "LOWEST_HP" | "HIGHEST_HP" | "LOWEST_ATTACK" | "HIGHEST_ATTACK"
  | "HIGHEST_PRINTED_ATTACK" | "MOST_INJURED" | "OLDEST" | "NEWEST";

const rank: Record<V3UnitRank, (unit: CardInstance) => number> = {
  LOWEST_HP: (unit) => unit.hp,
  HIGHEST_HP: (unit) => -unit.hp,
  LOWEST_ATTACK: (unit) => unit.attack,
  HIGHEST_ATTACK: (unit) => -unit.attack,
  HIGHEST_PRINTED_ATTACK: (unit) => -printedUnitAttack(unit),
  MOST_INJURED: (unit) => unit.hp - unit.maxHp,
  OLDEST: (unit) => unit.deploymentSequence,
  NEWEST: (unit) => -unit.deploymentSequence,
};

export function selectV3Unit<T extends CardInstance>(units: readonly T[], order: V3UnitRank): T | undefined {
  return units.filter((unit) => unit.hp > 0 && (order !== "MOST_INJURED" || unit.hp < unit.maxHp))
    .sort((a, b) => rank[order](a) - rank[order](b) || a.deploymentSequence - b.deploymentSequence)[0];
}

export function selectReactivationTarget(state: MatchState, source: CardInstance, maxAttack = Infinity) {
  return selectV3Unit(unitsInLane(state.lanes[source.lane], source.owner).filter((unit) =>
    unit.instanceId !== source.instanceId && canReactivate(unit, state.turn) && unit.attack <= maxAttack), "LOWEST_ATTACK");
}

export function reactivateUnit(
  state: MatchState, events: GameEvent[], sourceId: string, targetId: string, origin?: V3EventDetails, bonus = 0,
): boolean {
  const source = livingUnit(state, sourceId);
  const target = livingUnit(state, targetId);
  if (!source || !target?.combat || source.instanceId === targetId || source.owner !== target.owner ||
      source.lane !== target.lane || !canReactivate(target, state.turn) || state.combatResolved) return false;
  const metadata = { sourceId, sourceVariantId: source.variantId, sourceFaction: source.owner, sourceLane: source.lane, ...origin };
  if (bonus) addAttack(state, events, target, bonus, "reactivation bonus", metadata);
  target.combat.reactivatedThisTurn = true;
  pushEvent(state, events, {
    type: "REACTIVATED", actor: source.owner, sourceId, targetIds: [targetId],
    message: `${unitLabel(target)} reactivated`, data: { lane: target.lane },
    v3: { ...metadata, ...v3Target(target) },
  });
  return true;
}

export function adjacentLanes(lane: LaneIndex): LaneIndex[] {
  return ([0, 1, 2] as const).filter((other) => Math.abs(lane - other) === 1);
}

/** Choose before checking capacity. Physical left wins tied scores. */
export function lowestAdjacentScore(state: MatchState, lane: LaneIndex, side: Side): LaneIndex {
  return adjacentLanes(lane).sort((a, b) => laneHpTotal(state, side, a) - laneHpTotal(state, side, b) || a - b)[0]!;
}

export function copyV3Attack(
  state: MatchState, events: GameEvent[], targetId: string, value: number, cap: number, origin?: V3EventDetails,
): boolean {
  const target = livingUnit(state, targetId);
  if (!target?.combat) return false;
  const before = target.attack;
  const baseline = Math.max(printedUnitAttack(target), Math.min(value, cap));
  target.combat.attackBaseline = { value: baseline, expiresAtTurnEnd: state.turn };
  target.attack = Math.max(0, v3RawAttack(target, state.turn));
  pushEvent(state, events, {
    type: "POWER_CHANGED", sourceId: origin?.sourceId, targetIds: [targetId], before, after: target.attack,
    message: `${unitLabel(target)} copied an Attack baseline of ${baseline}`,
    data: { reason: "copy", baseline, lane: target.lane }, v3: { ...origin, ...v3Target(target) },
  });
  return true;
}

export function grantV3Protection(
  state: MatchState, events: GameEvent[], targetId: string, protection: "SHIELD" | "WARD", amount = 1,
  origin?: V3EventDetails,
): boolean {
  const target = livingUnit(state, targetId);
  if (!target?.combat || amount <= 0) return false;
  const until = { expiresAtTurnEnd: state.turn };
  const { combat } = target;
  const before = protection === "SHIELD"
    ? Number((combat.fullShield?.expiresAtTurnEnd ?? -1) >= state.turn)
    : (combat.ward?.expiresAtTurnEnd ?? -1) >= state.turn ? combat.ward!.amount : 0;
  const after = protection === "SHIELD" ? 1 : Math.max(before, amount);
  if (before === after) return false;
  if (protection === "SHIELD") combat.fullShield = until;
  else combat.ward = { ...until, amount: after };
  protectionEvent(state, events, target, protection, before, after, "applied", origin);
  return true;
}

export function protectionEvent(
  state: MatchState, events: GameEvent[], target: CardInstance, protection: "SHIELD" | "WARD",
  before: number, after: number, action: "applied" | "consumed" | "expired", origin?: V3EventDetails,
) {
  pushEvent(state, events, {
    type: protection === "SHIELD" ? "SHIELD_CHANGED" : "WARD_CHANGED",
    actor: target.owner, sourceId: origin?.sourceId, targetIds: [target.instanceId], before, after,
    message: `${unitLabel(target)} ${protection.toLowerCase()} ${action}`,
    data: { action, lane: target.lane }, v3: { ...origin, ...v3Target(target) },
  });
}

export function hasV3Uses(unit: CardInstance, ability: V3AbilityDefinition): boolean {
  return !!unit.combat && (!ability.usageLimit ||
    (unit.combat.abilityUses[ability.id] ?? 0) < ability.usageLimit.maxPerMatch);
}

export function countV3Use(
  unit: CardInstance, ability: V3AbilityDefinition, outcome: NonNullable<V3AbilityDefinition["usageLimit"]>["countOn"],
  actualAmount: number,
): boolean {
  if (!(actualAmount > 0) || !unit.combat || ability.usageLimit?.countOn !== outcome || !hasV3Uses(unit, ability)) return false;
  const used = (unit.combat.abilityUses[ability.id] ?? 0) + 1;
  unit.combat.abilityUses[ability.id] = used;
  if (ability.usageLimit.maxPerMatch === 1) unit.combat.oncePerMatchFlags[ability.id] = true;
  return true;
}

export function expireV3Turn(state: MatchState, events: GameEvent[]) {
  for (const unit of allUnits(state)) {
    const { combat } = unit;
    if (!combat) continue;
    if (combat.fullShield && combat.fullShield.expiresAtTurnEnd <= state.turn) {
      delete combat.fullShield;
      protectionEvent(state, events, unit, "SHIELD", 1, 0, "expired");
    }
    if (combat.ward && combat.ward.expiresAtTurnEnd <= state.turn) {
      const { amount } = combat.ward;
      delete combat.ward;
      protectionEvent(state, events, unit, "WARD", amount, 0, "expired");
    }
    combat.reactivatedThisTurn = false;
    combat.normalAttackUsedThisTurn = false;
    if (combat.attackBaseline && combat.attackBaseline.expiresAtTurnEnd <= state.turn) delete combat.attackBaseline;
    combat.attackModifiers = combat.attackModifiers.filter((part) => part.expiresAtTurnEnd > state.turn);
    const before = unit.attack;
    unit.attack = Math.max(0, v3RawAttack(unit, state.turn));
    if (before !== unit.attack) pushEvent(state, events, {
      type: "POWER_CHANGED", targetIds: [unit.instanceId], before, after: unit.attack,
      message: `${unitLabel(unit)}'s temporary Attack expired`,
      data: { reason: "expiry", lane: unit.lane }, v3: v3Target(unit),
    });
  }
}
