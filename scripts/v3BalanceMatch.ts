import { isDeepStrictEqual } from "node:util";
import { lockBotPlan, initialBotRng, type BotPolicy } from "../src/ai/simulate";
import { getV3CardDefinition, getCharacterIdentity } from "../src/data/combatV3";
import { applyCommand, resolveNext } from "../src/engine/gameEngine";
import { createMatch, getPlayerView } from "../src/engine/gameState";
import { allUnits, findUnit, otherSide } from "../src/engine/helpers";
import { getLaneScores } from "../src/engine/scoring";
import type { CardInstance, GameEvent, LaneIndex, MatchState, Side, V3CardDefinition } from "../src/engine/types";
import { selectReactivationTarget } from "../src/engine/v3Actions";
import type { PresentationOrigin } from "../src/engine/helpers";
import { SIDES, validateScenario, type Scenario } from "./v3BalanceScenarios";
import { classifyDeath, locationLeads, locationTransition } from "./v3Telemetry";

const LANES = [0, 1, 2] as const;
const REACTIVATORS = ["TE-050:guardian", "TE-017:shadow"];

function check(condition: unknown, explanation: string): asserts condition {
  if (!condition) throw new Error(explanation);
}

const metrics = {
  included: 0, drawn: 0, deployed: 0, deployTurn: 0, win: 0, draw: 0, survived: 0, energy: 0,
  earlyDeath: 0, preEntryDeath: 0, opportunities: 0, activations: 0, noEffect: 0,
  postEntryPreBasicDeath: 0, basicDeath: 0, reactionDeath: 0, endTurnDeath: 0,
  affordableMatches: 0, affordableTurns: 0, noEffectNoEnemy: 0, noEffectNoNewEnemy: 0,
  noEffectNoWoundedAlly: 0, noEffectPrevented: 0, noEffectOther: 0, wardConsumed: 0, fullShieldBlocks: 0,
  basicAttack: 0, basicDamageAllocated: 0, basicPreventionAllocated: 0, basicWasteAllocated: 0,
  directDamage: 0, reactionDamage: 0, preventedGranted: 0,
  overkill: 0, unusedDamage: 0, incomingPrevented: 0, healed: 0, reinforced: 0, reinforcementReceived: 0,
  drainDamage: 0, drainHealed: 0, wardGranted: 0, shieldedAllies: 0, tokens: 0, tokensSurvived: 0,
  moves: 0, suppressedAttack: 0, copiedAttack: 0, reactivationTargets: 0, reactivations: 0,
  reactivatedAttack: 0, reactivatedDamageAllocated: 0, highAttackReactivations: 0, highAttackDamageAllocated: 0,
  reactions: 0, endTurnActivations: 0, crossLaneHealing: 0, turn5Deployments: 0, turn6Deployments: 0, turn6Wins: 0,
  turn5MultiCardPlans: 0, turn6MultiCardPlans: 0, turn6SplitPlans: 0,
  turn6LeadGains: 0, turn6Reversals: 0, turn6LaneWins: 0,
};
export type CardMetrics = typeof metrics;
export const newCardMetrics = (): CardMetrics => ({ ...metrics });

const sideMetrics = {
  locations: 0, hp: 0, damage: 0, prevented: 0, healed: 0, reinforced: 0, unusedEnergy: 0,
  turn6Reversals: 0, turn6LeadGains: 0,
  turn6NeutralGains: 0, turn6NeutralLosses: 0,
};
export type SideMetrics = typeof sideMetrics;
export const newSideMetrics = (): SideMetrics => ({ ...sideMetrics });

const locationMetrics = {
  appeared: 0, guardian: 0, shadow: 0, neutral: 0, triggers: 0, hpGained: 0, hpLost: 0,
  guardianHpDelta: 0, shadowHpDelta: 0, wardBlocked: 0, immunityBlocked: 0, immunePools: 0,
  shieldInteractions: 0, characterWardInteractions: 0, finalTriggers: 0, finalLeadChanges: 0,
  characterEffects: 0, turn6Reversals: 0,
  turn6NeutralGains: 0, turn6NeutralLosses: 0,
};
export type LocationMetrics = typeof locationMetrics;
export const newLocationMetrics = (): LocationMetrics => ({ ...locationMetrics });

export function auditView(state: MatchState, side: Side) {
  const enemy = otherSide(side);
  const privatePlayer = state.players[enemy];
  const altered: MatchState = {
    ...state, seed: (state.seed + 1) >>> 0, rngState: (state.rngState + 1) >>> 0,
    revealOrder: [...state.revealOrder].reverse() as MatchState["revealOrder"],
    players: { ...state.players, [enemy]: { ...privatePlayer,
      hand: privatePlayer.hand.map((_, i) => ({ instanceId: `sentinel-${i}`, definitionId: "private-hand" })),
      deck: privatePlayer.deck.map(() => "private-draw"), queue: [{ lane: 0, cardInstanceId: "private-plan" }],
    } },
    lanes: state.lanes.map((lane) => lane.location.revealed ? lane :
      { ...lane, location: { ...lane.location, definitionId: "private-location" } }) as MatchState["lanes"],
  };
  check(isDeepStrictEqual(getPlayerView(state, side), getPlayerView(altered, side)), `Private data changed ${side} AI observations`);
}

export function auditBoard(state: MatchState) {
  const ids = new Set<string>();
  const scores = getLaneScores(state);
  for (const side of SIDES) {
    const player = state.players[side];
    check(Number.isInteger(player.energy) && player.energy >= 0, `${side} energy ${player.energy}`);
    for (const id of [...player.deck, ...player.hand.map((card) => card.definitionId)]) {
      check(getV3CardDefinition(id, side), `${side} has illegal card ${id}`);
    }
    for (const lane of state.lanes) {
      let hp = 0;
      const units = lane.units[side];
      const reserved = player.pending.filter((play) => play.lane === lane.lane).length;
      check(units.length === 4 && units.filter(Boolean).length + reserved <= 4, `Capacity in ${side}/${lane.lane}`);
      units.forEach((unit, slot) => {
        if (!unit) return;
        check(unit.owner === side && unit.lane === lane.lane && unit.slot === slot && !ids.has(unit.instanceId), `Invalid slot for ${unit.instanceId}`);
        ids.add(unit.instanceId);
        check(Number.isInteger(unit.hp) && unit.hp > 0 && unit.hp <= unit.maxHp, `Invalid HP for ${unit.instanceId}: ${unit.hp}/${unit.maxHp}`);
        check(Number.isInteger(unit.attack) && unit.attack >= 0, `Invalid Attack for ${unit.instanceId}`);
        hp += unit.hp;
        if (unit.definitionId) {
          const def = getV3CardDefinition(unit.definitionId, side);
          check(def && def.id === unit.variantId && unit.origin === "HAND", `Invalid variant ${unit.variantId}`);
          check((unit.combat?.abilityUses[def.ability.id] ?? 0) <= (def.ability.usageLimit?.maxPerMatch ?? Infinity),
            `Ability cap exceeded for ${unit.instanceId}`);
        } else {
          check(unit.origin === "SUMMON" && !unit.combat?.reactivatedThisTurn && !unit.combat?.normalAttackUsedThisTurn,
            `Illegal token attack by ${unit.instanceId}`);
        }
      });
      check(scores[side][lane.lane] === hp, `HP score mismatch for ${side}/${lane.lane}`);
    }
  }
  for (const unit of state.removed) check(unit.hp === 0 && !ids.has(unit.instanceId), `Invalid removal ${unit.instanceId}`);
}

export interface MatchRecord {
  winner: Side | "DRAW";
  tactics: Record<Side, SideMetrics>;
  cards: Record<string, CardMetrics>;
  locations: Record<string, LocationMetrics>;
  leadAtSix: number[];
  finalLanes: number[];
  elapsedMs: number;
  decisionTimes: number[];
}

function contributions(at: MatchState): number[] {
  const scores = getLaneScores(at);
  return LANES.map((lane) => Math.sign(scores.GUARDIAN[lane] - scores.SHADOW[lane]));
}

export function measureScenario(scenario: Scenario, policy: BotPolicy = "legacy"): MatchRecord {
  validateScenario(scenario);
  const started = performance.now();
  const { seed, decks, initiative } = scenario;
  const config = { rules: "V3" as const, guardianDeck: [...decks.GUARDIAN], shadowDeck: [...decks.SHADOW],
    locationIds: scenario.locations, initialInitiative: initiative };
  let state = createMatch(config, seed);
  const initial = applyCommand(state, { type: "START_MATCH" });
  check(!initial.error, initial.error ?? "Could not start");
  state = initial.state;
  const tactics = { GUARDIAN: newSideMetrics(), SHADOW: newSideMetrics() };
  const cards: Record<string, CardMetrics> = {};
  const locations = Object.fromEntries(state.lanes.map((lane) => [lane.location.definitionId, { ...newLocationMetrics(), appeared: 1 }]));
  const card = (def: V3CardDefinition) => cards[def.id] ??= newCardMetrics();
  for (const side of SIDES) {
    for (const id of decks[side]) card(getV3CardDefinition(id, side)!).included++;
    for (const opening of state.players[side].hand) card(getV3CardDefinition(opening.definitionId, side)!).drawn++;
  }
  const records = new Map<string, { def: V3CardDefinition; turn: number; lane: LaneIndex; entered: boolean }>();
  const owners = new Map<string, Side>();
  const wards = new Map<string, string>();
  const shields = new Map<string, string>();
  const summons = new Map<string, string>();
  const normalAttacks = new Set<string>();
  const reactionUsed = new Set<string>();
  const reactivated = new Map<string, { source: string; high: boolean }>();
  const activations = new Map<number, { card: CardMetrics; didSomething: boolean; reaction: boolean;
    prevented: boolean; missingEnemy: boolean; missingNewEnemy: boolean; missingWoundedAlly: boolean }>();
  const recent: string[] = [];
  const finalLocationBefore = new Map<string, number>();
  let leadAtSix: number[] = [];
  let stableLeadAtSix = new Map<string, number>();
  let resolutionStep: "entry" | "basic" | "endTurn" = "entry";
  const available = new Set<string>();
  const decisionTimes: number[] = [];
  let ended = 0;
  let finished = 0;
  let locationContext: string | undefined;
  let locationMoveHp: string[] = [];
  const rng = initialBotRng(seed);

  function observe(at: MatchState, event: GameEvent, origin?: PresentationOrigin) {
    const { type, data, v3, turn, actor, sourceId } = event;
    recent.push(`${event.id}:${type}${actor ? `:${actor}` : ""}${sourceId ? `:${sourceId}` : ""}`);
    if (recent.length > 16) recent.shift();
    const source = v3?.sourceVariantId ? cards[v3.sourceVariantId] : undefined;
    const targetId = event.targetIds?.[0];
    const targetSide = v3?.targetFaction ?? (targetId ? owners.get(targetId) : undefined);
    const lane = at.lanes[Number(data?.lane)];
    const location = lane?.location.revealed ? locations[lane.location.definitionId] : undefined;
    const damage = v3?.damage;
    const delta = (event.after ?? 0) - (event.before ?? 0);
    const activation = origin?.activation === undefined ? undefined : activations.get(origin.activation);
    const impact = type === "REACTIVATED" || type === "TOKEN_SUMMONED" || type === "CHARACTER_MOVED" ||
      type === "CARD_DRAWN" || ((type === "HP_CHANGED" || type === "POWER_CHANGED") && delta !== 0) ||
      ((type === "SHIELD_CHANGED" || type === "WARD_CHANGED") && data?.action === "applied");
    if (source && sourceId && (impact || type === "DAMAGE_RESOLVED")) {
      const caster = findUnit(at, sourceId)?.unit;
      check(caster && caster.hp > 0, `Effect ${type} from destroyed ${sourceId}`);
    }
    if (activation && impact) activation.didSomething = true;
    if (activation && type === "DAMAGE_PREVENTED") activation.prevented = true;
    if (location && source && impact) location.characterEffects++;
    if (type === "CARD_DEPLOYED" && sourceId && actor) {
      const id = String(data?.definitionId);
      const def = getV3CardDefinition(id, actor);
      check(def && v3?.sourceVariantId === def.id, `Deployment variant mismatch for ${id}`);
      const record = card(def);
      record.deployed++;
      record.deployTurn += turn;
      record.energy += def.energy;
      if (turn === 5) record.turn5Deployments++;
      if (turn === 6) record.turn6Deployments++;
      if (def.ability.timings.includes("ON_DEPLOY")) record.opportunities++;
      records.set(sourceId, { def, turn, lane: Number(data?.lane) as LaneIndex, entered: false });
      owners.set(sourceId, actor);
    } else if (type === "CARD_DRAWN" && actor) {
      card(getV3CardDefinition(String(data?.definitionId), actor)!).drawn++;
    } else if (type === "ABILITY_TRIGGERED" && sourceId && source) {
      const unit = findUnit(at, sourceId)?.unit;
      check(unit && unit.hp > 0, `Ability from destroyed ${sourceId}`);
      const opponents = at.lanes[unit.lane].units[otherSide(unit.owner)].filter((candidate) => candidate && candidate.hp > 0);
      const text = records.get(sourceId)?.def.ability.description.toLowerCase() ?? "";
      const healLanes = text.includes("every lane where") ? at.lanes.filter((lane) =>
        lane.units[unit.owner].reduce((sum, card) => sum + (card?.hp ?? 0), 0) <
        lane.units[otherSide(unit.owner)].reduce((sum, card) => sum + (card?.hp ?? 0), 0))
        : text.includes("here") && !text.includes("adjacent") ? [at.lanes[unit.lane]] : at.lanes;
      const hasWoundedAlly = healLanes.some((lane) => lane.units[unit.owner].some((candidate) =>
        candidate && (candidate.instanceId !== unit.instanceId || !text.includes("other")) &&
        candidate.hp > 0 && candidate.hp < candidate.maxHp));
      activations.set(event.id, { card: source, didSomething: false, reaction: data?.trigger === "ON_DAMAGE_SURVIVED",
        prevented: false, missingEnemy: text.includes("enemy here") && !opponents.length,
        missingNewEnemy: text.includes("newly deployed enemy") &&
          !opponents.some((candidate) => candidate?.origin === "HAND" && candidate.deploymentTurn === turn),
        missingWoundedAlly: /heal|wounded|injured/.test(text) && !hasWoundedAlly });
      source.activations++;
      if (data?.trigger === "ON_DEPLOY") {
        const entry = records.get(sourceId);
        check(entry && !entry.entered, `Unauthorized entry for ${sourceId}`);
        entry.entered = true;
      }
      if (data?.trigger === "END_OF_TURN") source.endTurnActivations++;
      if (data?.trigger === "ON_DAMAGE_SURVIVED") {
        check(!reactionUsed.has(sourceId), `Repeated reaction for ${sourceId}`);
        reactionUsed.add(sourceId);
        source.reactions++;
      }
      if (REACTIVATORS.includes(v3!.sourceVariantId!) &&
          selectReactivationTarget(at, unit, unit.owner === "GUARDIAN" ? 2 : Infinity)) source.reactivationTargets++;
    } else if (type === "REACTIVATED" && targetId && sourceId) {
      const key = `${turn}/${targetId}`;
      const target = findUnit(at, targetId)?.unit;
      const caster = findUnit(at, sourceId)?.unit;
      check(source && v3?.sourceVariantId && REACTIVATORS.includes(v3.sourceVariantId) &&
        caster && target && caster.hp > 0 && target.hp > 0 && target.origin === "HAND" &&
        target.owner === caster.owner && target.lane === caster.lane && target.deploymentTurn < turn &&
        !reactivated.has(key) && !normalAttacks.has(key) && (caster.owner !== "GUARDIAN" || target.attack <= 2),
      `Unauthorized reactivation ${sourceId} → ${targetId}`);
      reactivated.set(key, { source: v3.sourceVariantId, high: target.attack >= 5 });
      source.reactivations++;
      if (target.attack >= 5) source.highAttackReactivations++;
    } else if (type === "ATTACK_POOL" && actor && damage) {
      const ids = data?.attackerIds as string[];
      const attacks = data?.effectiveAttacks as number[];
      check(ids && attacks && ids.length === attacks.length && attacks.reduce((a, b) => a + b, 0) === damage.incoming,
        `Invalid basic pool ${event.id}`);
      for (const [index, id] of ids.entries()) {
        const unit = findUnit(at, id)?.unit;
        const key = `${turn}/${id}`;
        const reactivation = reactivated.get(key);
        check(unit && unit.hp > 0 && unit.owner === actor && unit.origin === "HAND" && !normalAttacks.has(key) &&
          (unit.deploymentTurn === turn || reactivation) && attacks[index] === unit.attack, `Illegal normal attack ${key}`);
        normalAttacks.add(key);
        const entry = records.get(id);
        check(entry, `Untracked attacker ${id}`);
        const metric = card(entry.def);
        const attack = attacks[index]!;
        const allocation = damage.incoming ? damage.actualHpLost * attack / damage.incoming : 0;
        if (unit.deploymentTurn === turn && entry.def.ability.timings.includes("COMBAT_START")) metric.opportunities++;
        metric.basicAttack += attack;
        metric.basicDamageAllocated += allocation;
        if (damage.incoming) {
          metric.basicPreventionAllocated += damage.prevented * attack / damage.incoming;
          metric.basicWasteAllocated += (damage.overkill + damage.unused) * attack / damage.incoming;
        }
        if (reactivation) {
          cards[reactivation.source]!.reactivatedAttack += attack;
          cards[reactivation.source]!.reactivatedDamageAllocated += allocation;
          if (reactivation.high) cards[reactivation.source]!.highAttackDamageAllocated += allocation;
        }
      }
    } else if (type === "DAMAGE_RESOLVED" && damage) {
      check(Object.values(damage).every((value) => Number.isInteger(value) && value >= 0) &&
        damage.incoming === damage.actualHpLost + damage.overkill + damage.unused + damage.prevented,
      `Invalid damage ledger at event ${event.id}`);
      if (actor) tactics[actor].damage += damage.actualHpLost;
      if (source) {
        if (data?.reason === "overflow") source.reactionDamage += damage.actualHpLost;
        else source.directDamage += damage.actualHpLost;
        source.overkill += damage.overkill;
        source.unusedDamage += damage.unused;
        source.incomingPrevented += damage.prevented;
        if (["TE-009:shadow", "TE-018:shadow", "TE-043:shadow", "TE-047:shadow"].includes(v3!.sourceVariantId!)) {
          source.drainDamage += damage.actualHpLost;
        }
      }
      const immuneIds = data?.immuneIds as string[] | undefined;
      if (damage.incoming > 0 && immuneIds?.length && data?.reason !== "damage" && data?.reason !== "location") {
        const allImmune = immuneIds.length === event.targetIds?.length;
        if (lane?.location.definitionId === "TE-L09" && location) {
          location.immunePools++;
          location.triggers++;
          location.immunityBlocked += damage.unused;
          if (immuneIds.some((id) => shields.has(id))) location.shieldInteractions++;
          if (immuneIds.some((id) => wards.has(id))) location.characterWardInteractions++;
        } else if (allImmune) {
          const shieldOwners = new Set(immuneIds.map((id) => shields.get(id)));
          const [holder] = shieldOwners;
          if (holder && shieldOwners.size === 1) cards[holder]!.preventedGranted += damage.unused;
        }
        if (location && lane?.location.definitionId === "TE-L08" && immuneIds.some((id) => shields.has(id))) {
          location.shieldInteractions++;
        }
        if (allImmune && actor) tactics[otherSide(actor)].prevented += damage.unused;
      }
    } else if (type === "DAMAGE_PREVENTED" && targetSide && targetId) {
      const prevented = -delta;
      tactics[targetSide].prevented += prevented;
      if (v3?.prevention === "LOCATION_WARD" && location) {
        location.wardBlocked += prevented;
        location.triggers++;
        if (wards.has(targetId)) location.characterWardInteractions++;
      } else if (v3?.prevention === "LOCATION_IMMUNITY" && location) {
        location.immunityBlocked += prevented;
        location.triggers++;
        if (shields.has(targetId)) location.shieldInteractions++;
        if (wards.has(targetId)) location.characterWardInteractions++;
      } else {
        const grant = v3?.prevention === "FULL_SHIELD" ? shields.get(targetId) : wards.get(targetId);
        if (grant) cards[grant]!.preventedGranted += prevented;
        if (grant && v3?.prevention === "FULL_SHIELD") cards[grant]!.fullShieldBlocks++;
      }
    } else if (type === "SHIELD_CHANGED" && targetId) {
      if (source && v3?.sourceVariantId && data?.action === "applied") {
        shields.set(targetId, v3.sourceVariantId);
        if (targetId !== sourceId) source.shieldedAllies++;
      } else if (event.after === 0) shields.delete(targetId);
    } else if (type === "WARD_CHANGED" && targetId) {
      if (source && v3?.sourceVariantId && data?.action === "applied") {
        wards.set(targetId, v3.sourceVariantId);
        source.wardGranted += delta;
      } else if (event.after === 0) {
        const grant = wards.get(targetId);
        if (grant && data?.action === "consumed") cards[grant]!.wardConsumed++;
        wards.delete(targetId);
      }
    } else if (type === "HP_CHANGED" && targetSide && targetId) {
      check((event.after ?? -1) >= 0, `Negative HP at event ${event.id}`);
      const reason = data?.reason;
      if (reason === "heal" || reason === "max-hp") {
        check(delta > 0 && (event.before ?? 0) > 0, `Illegal HP gain at event ${event.id}`);
        if (reason === "heal") {
          tactics[targetSide].healed += delta;
          if (source) {
            source.healed += delta;
            if (v3?.drainFrom) source.drainHealed += delta;
            if (v3?.sourceLane !== v3?.targetLane) source.crossLaneHealing += delta;
          }
        } else {
          tactics[targetSide].reinforced += delta;
          const recipient = records.get(targetId);
          if (recipient) card(recipient.def).reinforcementReceived += delta;
          if (source) source.reinforced += delta;
        }
      }
      const moveGrant = reason === "max-hp" ? locationMoveHp.shift() : undefined;
      const effectLocation = locations[moveGrant ?? (!source ? locationContext ?? "" : "")];
      if (effectLocation && (reason === "heal" || reason === "max-hp" || reason === "location")) {
        effectLocation.hpGained += Math.max(delta, 0);
        effectLocation.hpLost -= Math.min(delta, 0);
        if (targetSide === "GUARDIAN") effectLocation.guardianHpDelta += delta;
        else effectLocation.shadowHpDelta += delta;
      }
    } else if (type === "POWER_CHANGED") {
      check((event.after ?? -1) >= 0, `Negative effective Attack at event ${event.id}`);
      if (source && data?.reason !== "expiry") {
        if (delta < 0 && targetSide !== v3?.sourceFaction) source.suppressedAttack -= delta;
        if (data?.reason === "copy") source.copiedAttack += Math.max(0, delta);
      }
    } else if (type === "TOKEN_SUMMONED" && targetId && actor) {
      owners.set(targetId, actor);
      if (source && v3?.sourceVariantId) {
        source.tokens++;
        summons.set(targetId, v3.sourceVariantId);
      }
    } else if (type === "CHARACTER_MOVED" && source) {
      source.moves++;
    } else if (type === "LOCATION_TRIGGERED") {
      const id = String(data?.location);
      const entry = locations[id];
      check(entry && at.lanes.some((l) => l.location.definitionId === id && l.location.revealed), `Invalid location effect ${id}`);
      entry.triggers++;
      if (id === "TE-L03" || id === "TE-L10") locationMoveHp.push(id);
      else locationContext = id;
      if (turn === 6) {
        entry.finalTriggers++;
        const index = at.lanes.findIndex((current) => current.location.definitionId === id);
        if (!finalLocationBefore.has(id)) finalLocationBefore.set(id, contributions(at)[index]!);
      }
    } else if (type === "CHARACTER_REMOVED" && targetId) {
      const record = records.get(targetId);
      if (record) {
        const row = card(record.def);
        const phase = classifyDeath(at.pendingEntries.some((entry) => entry.instanceId === targetId), resolutionStep, data, activation?.reaction);
        row[phase]++;
        if (record.turn === turn && resolutionStep === "entry") row.earlyDeath++;
        if (activation?.reaction && phase === "preEntryDeath") row.reactionDeath++;
      }
    } else if (type === "TURN_ENDED") {
      check(turn === ended + 1, `Unexpected turn end ${turn}`);
      ended++;
    } else if (type === "MATCH_FINISHED") {
      check(ended === 6 && at.phase === "FINISHED", "Match finished before turn six cleanup");
      finished++;
    }
  }

  try {
    auditBoard(state);
    for (let turn = 1; turn <= 6; turn++) {
      check(state.phase === "PLAN" && state.turn === turn && state.initiative === (turn % 2 ? initiative : otherSide(initiative)),
        `Unexpected planning state on turn ${turn}`);
      if (turn === 6) {
        leadAtSix = contributions(state);
        stableLeadAtSix = locationLeads(state);
      }
      const budgets = { GUARDIAN: state.players.GUARDIAN.energy, SHADOW: state.players.SHADOW.energy };
      // Same commit order as the existing headless match runner. Both agents receive only their view.
      for (const side of SIDES) {
        auditView(state, side);
        if (state.lanes.some((lane) => lane.units[side].includes(null))) {
          for (const held of state.players[side].hand) {
            const def = getV3CardDefinition(held.definitionId, side)!;
            if (def.energy > budgets[side]) continue;
            const row = card(def);
            row.affordableTurns++;
            if (!available.has(def.id)) row.affordableMatches++;
            available.add(def.id);
          }
        }
        const result = lockBotPlan(state, side, policy, rng[side], (ms) => decisionTimes.push(ms));
        check(!result.error, result.error ?? "Could not lock");
        state = result.state;
      }
      check(state.phase === "RESOLVE", "Both locks failed to start resolution");
      for (const side of SIDES) {
        const pending = state.players[side].pending;
        const cost = pending.reduce((sum, play) => sum + getV3CardDefinition(play.definitionId, side)!.energy, 0);
        check(cost <= budgets[side] && state.players[side].energy === budgets[side] - cost, `Illegal Energy spend for ${side}`);
        tactics[side].unusedEnergy += state.players[side].energy;
        if (turn >= 5 && pending.length > 1) {
          const spread = new Set(pending.map(({ lane }) => lane)).size > 1;
          for (const play of pending) {
            const row = card(getV3CardDefinition(play.definitionId, side)!);
            if (turn === 5) row.turn5MultiCardPlans++;
            else {
              row.turn6MultiCardPlans++;
              if (spread) row.turn6SplitPlans++;
            }
          }
        }
      }
      auditBoard(state);
      for (let step = 0; state.phase === "RESOLVE"; step++) {
        check(step < 40, "Resolution stalled");
        locationContext = undefined;
        locationMoveHp = [];
        resolutionStep = !state.combatResolved ? (state.pendingEntries.length ||
          SIDES.some((side) => state.players[side].pending.length) ? "entry" : "basic") : "endTurn";
        state = resolveNext(state, observe).state;
        auditBoard(state);
      }
    }
    check(state.phase === "FINISHED" && state.result?.reason === "LANES" && finished === 1, "Invalid match result");
    const winner = state.result.winner;
    const finalLanes = contributions(state);
    for (const lane of state.lanes) {
      const sign = finalLanes[lane.lane]!;
      const row = locations[lane.location.definitionId]!;
      const outcome = state.result.lanes[lane.lane];
      const scores = getLaneScores(state);
      check(outcome?.guardianScore === scores.GUARDIAN[lane.lane] && outcome.shadowScore === scores.SHADOW[lane.lane],
        `Final score inconsistent with live HP in lane ${lane.lane}`);
      check(outcome.claimedBy === (sign > 0 ? "GUARDIAN" : sign < 0 ? "SHADOW" : "NEUTRAL"), "Final controller mismatch");
      row[sign > 0 ? "guardian" : sign < 0 ? "shadow" : "neutral"]++;
      const former = stableLeadAtSix.get(lane.location.definitionId);
      check(former !== undefined && former === leadAtSix[lane.lane], "Turn-six location identity or lane changed");
      const transition = locationTransition(former, sign);
      if (transition === "reversal") row.turn6Reversals++;
      if (transition === "neutralGain") row.turn6NeutralGains++;
      if (transition === "neutralLoss") row.turn6NeutralLosses++;
      if (finalLocationBefore.has(lane.location.definitionId) && finalLocationBefore.get(lane.location.definitionId) !== sign) row.finalLeadChanges++;
      for (const side of SIDES) {
        const ownSign = side === "GUARDIAN" ? 1 : -1;
        tactics[side].hp += scores[side][lane.lane];
        if (sign === ownSign) {
          tactics[side].locations++;
          if (leadAtSix[lane.lane] !== ownSign) tactics[side].turn6LeadGains++;
          if (leadAtSix[lane.lane] === -ownSign) tactics[side].turn6Reversals++;
          if (transition === "neutralGain") tactics[side].turn6NeutralGains++;
        }
        if (transition === "neutralLoss" && former === ownSign) tactics[side].turn6NeutralLosses++;
      }
    }
    const expected = Math.sign(tactics.GUARDIAN.locations - tactics.SHADOW.locations);
    check(winner === (expected > 0 ? "GUARDIAN" : expected < 0 ? "SHADOW" : "DRAW"), "Invalid winner");
    for (const [id, record] of records) {
      const row = card(record.def);
      const side = record.def.faction;
      if (winner === side) row.win++;
      if (winner === "DRAW") row.draw++;
      if (findUnit(state, id)) row.survived++;
      if (record.turn === 6) {
        if (winner === side) row.turn6Wins++;
        const sign = side === "GUARDIAN" ? 1 : -1;
        if (finalLanes[record.lane] === sign) {
          row.turn6LaneWins++;
          if (leadAtSix[record.lane] !== sign) row.turn6LeadGains++;
          if (leadAtSix[record.lane] === -sign) row.turn6Reversals++;
        }
      }
    }
    for (const [id, source] of summons) if (findUnit(state, id)) cards[source]!.tokensSurvived++;
    for (const event of activations.values()) if (!event.didSomething) {
      event.card.noEffect++;
      const reason = event.prevented ? "noEffectPrevented" : event.missingNewEnemy ? "noEffectNoNewEnemy"
        : event.missingEnemy ? "noEffectNoEnemy" : event.missingWoundedAlly ? "noEffectNoWoundedAlly" : "noEffectOther";
      event.card[reason]++;
    }
    return { winner, tactics, cards, locations, leadAtSix, finalLanes, elapsedMs: performance.now() - started, decisionTimes };
  } catch (error) {
    throw new Error(`Turn ${state.turn} ${state.phase}: ${error instanceof Error ? error.message : String(error)}. Recent events: ${recent.join(", ")}`);
  }
}

export function characterName(id: string): string {
  return getCharacterIdentity(id)?.name ?? id;
}
