import type {
  CardInstance,
  GameEvent,
  LaneIndex,
  MatchState,
  Side,
} from "./types";
import {
  SIDES,
  addAttack,
  addMaxAndCurrentHp,
  drawCards,
  healUnit,
  laneHpTotal,
  pushEvent,
  sortByOldest,
  unitLabel,
  unitsInLane,
} from "./helpers";
import { dealDamage } from "./combat";
import { triggerDamageReactions } from "./effects";
import { moveUnitToLane } from "./movement";
import { getLocationDefinition } from "../data/index";
import { printedDefinition, usesV3 } from "./v3Rules";
import { V3Resolution } from "./v3Combat";

function handlerOf(state: MatchState, lane: LaneIndex): string | null {
  const loc = state.lanes[lane].location;
  if (!loc.revealed) return null;
  return getLocationDefinition(loc.definitionId)?.handler ?? null;
}

/** Scheduled "turn 2" event: end of turn 2 if revealed by then, else end of turn 3. */
export function deferredTurn(loc: { revealTurn: number }): number {
  return loc.revealTurn <= 2 ? 2 : 3;
}

function mostInjured(units: CardInstance[]): CardInstance | null {
  let best: CardInstance | null = null;
  let bestMissing = 0;
  for (const u of units) {
    const missing = u.maxHp - u.hp;
    if (missing <= 0) continue;
    if (
      !best ||
      missing > bestMissing ||
      (missing === bestMissing && u.deploymentSequence < best.deploymentSequence)
    ) {
      best = u;
      bestMissing = missing;
    }
  }
  return best;
}

function oldest(units: CardInstance[]): CardInstance | null {
  const sorted = sortByOldest(units);
  return sorted[0] ?? null;
}

function lowestHp(units: CardInstance[]): CardInstance | null {
  let best: CardInstance | null = null;
  for (const u of units) {
    if (
      !best ||
      u.hp < best.hp ||
      (u.hp === best.hp && u.deploymentSequence < best.deploymentSequence)
    ) {
      best = u;
    }
  }
  return best;
}

function highestHp(units: CardInstance[]): CardInstance | null {
  let best: CardInstance | null = null;
  for (const u of units) {
    if (
      !best ||
      u.hp > best.hp ||
      (u.hp === best.hp && u.deploymentSequence < best.deploymentSequence)
    ) {
      best = u;
    }
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* Placement modifiers (before entry ability)                          */
/* ------------------------------------------------------------------ */

export function applyPlacementModifiers(
  state: MatchState,
  events: GameEvent[],
  unit: CardInstance,
  laneIndex: LaneIndex,
  side: Side,
  printedEnergy: number,
): void {
  const handler = handlerOf(state, laneIndex);
  if (!handler) return;
  const loc = state.lanes[laneIndex].location;

  if (handler === "TE-L11") {
    // Pearl Shield: first Echo per side played here with printed Energy 1 or 2.
    if ((printedEnergy === 1 || printedEnergy === 2) && loc.counters[side] === 0) {
      loc.counters[side] = 1;
      pushEvent(state, events, {
        type: "LOCATION_TRIGGERED",
        actor: side,
        targetIds: [unit.instanceId],
        message: `Nilmoti Dweep's Pearl Shield grants +2 max/current HP`,
        data: { location: "TE-L11" },
      });
      addMaxAndCurrentHp(state, events, unit, 2);
    }
    return;
  }

  if (handler === "TE-L15") {
    // Above the Clouds: whenever a printed Energy 5+ Echo is played here.
    if (printedEnergy >= 5) {
      pushEvent(state, events, {
        type: "LOCATION_TRIGGERED",
        actor: side,
        targetIds: [unit.instanceId],
        message: `Meghshikhor's Above the Clouds grants +2 Attack`,
        data: { location: "TE-L15" },
      });
      addAttack(state, events, unit, 2, "Above the Clouds");
    }
  }
}

/* ------------------------------------------------------------------ */
/* Origin post-play trigger (after entry resolves)                     */
/* ------------------------------------------------------------------ */

export function applyPostEntryPlayHook(
  state: MatchState,
  events: GameEvent[],
  sourceId: string,
  originLane: LaneIndex,
  side: Side,
  printedEnergy: number,
): void {
  const handler = handlerOf(state, originLane);
  if (handler !== "TE-L05") return;
  const loc = state.lanes[originLane].location;
  // Jadubazar: first printed Energy 2 Echo per side played here draws 1.
  // A successful original placement still counts even if the unit moved or died.
  if (printedEnergy === 2 && loc.counters[side] === 0) {
    loc.counters[side] = 1;
    pushEvent(state, events, {
      type: "LOCATION_TRIGGERED",
      actor: side,
      targetIds: [sourceId],
      message: `Jadubazar's One More Plate draws a card after entry resolves`,
      data: { location: "TE-L05" },
    });
    drawCards(state, events, side, 1);
  }
}

/* ------------------------------------------------------------------ */
/* End-of-turn location effects (physical left-to-right)               */
/* ------------------------------------------------------------------ */

export function runLocationEndOfTurn(
  state: MatchState, events: GameEvent[], v3 = usesV3(state) ? new V3Resolution(state, events) : undefined,
): void {
  for (const laneIndex of [0, 1, 2] as LaneIndex[]) {
    const lane = state.lanes[laneIndex];
    if (!lane.location.revealed) continue;
    const handler = handlerOf(state, laneIndex);
    if (!handler) continue;
    const loc = lane.location;

    switch (handler) {
      case "TE-L01": {
        // Bonchhaya: each side heals its most injured surviving Echo here by 1.
        const heals: Array<{ side: Side; unit: CardInstance }> = [];
        for (const side of SIDES) {
          const target = mostInjured(unitsInLane(lane, side));
          if (target) heals.push({ side, unit: target });
        }
        if (heals.length === 0) break;
        pushEvent(state, events, {
          type: "LOCATION_TRIGGERED",
          message: `Bonchhaya's Forest Sanctuary heals wounded Echoes`,
          data: { location: "TE-L01" },
        });
        for (const h of heals) healUnit(state, events, h.unit, 1);
        break;
      }

      case "TE-L04": {
        // Nagar Rekha: Last Train (turn 2, or 3 if revealed on turn 3).
        if (state.turn !== deferredTurn(loc)) break;
        const movers: Array<{ side: Side; unit: CardInstance }> = [];
        for (const side of SIDES) {
          const target = oldest(unitsInLane(lane, side));
          if (target) movers.push({ side, unit: target });
        }
        if (movers.length === 0) break;
        pushEvent(state, events, {
          type: "LOCATION_TRIGGERED",
          message: `Nagar Rekha's Last Train departs`,
          data: { location: "TE-L04" },
        });
        const destination = (laneIndex < 2 ? laneIndex + 1 : laneIndex - 1) as LaneIndex;
        for (const m of movers) {
          moveUnitToLane(state, events, m.unit, destination);
        }
        break;
      }

      case "TE-L06": {
        // Bijoy Arena: Crowd Roar at end of turn 4 when both sides are tied here.
        if (state.turn !== 4) break;
        const g = unitsInLane(lane, "GUARDIAN");
        const s = unitsInLane(lane, "SHADOW");
        if (g.length === 0 || s.length === 0) break;
        if (laneHpTotal(state, "GUARDIAN", laneIndex) !== laneHpTotal(state, "SHADOW", laneIndex)) {
          break;
        }
        const gTarget = oldest(g);
        const sTarget = oldest(s);
        pushEvent(state, events, {
          type: "LOCATION_TRIGGERED",
          message: `Bijoy Arena's Crowd Roar empowers the oldest Echo on each side`,
          data: { location: "TE-L06" },
        });
        if (gTarget) addMaxAndCurrentHp(state, events, gTarget, 2);
        if (sTarget) addMaxAndCurrentHp(state, events, sTarget, 2);
        break;
      }

      case "TE-L12": {
        // Neel Hrod: end of turn 3, heal most injured Echo at each adjacent lane.
        if (state.turn !== 3) break;
        const actions: Array<{ unit: CardInstance }> = [];
        for (const side of SIDES) {
          if (unitsInLane(lane, side).length === 0) continue;
          for (const adj of [laneIndex - 1, laneIndex + 1]) {
            if (adj < 0 || adj > 2) continue;
            const target = mostInjured(unitsInLane(state.lanes[adj as LaneIndex], side));
            if (target) actions.push({ unit: target });
          }
        }
        if (actions.length === 0) break;
        pushEvent(state, events, {
          type: "LOCATION_TRIGGERED",
          message: `Neel Hrod's Lake of Renewal heals adjacent Echoes`,
          data: { location: "TE-L12" },
        });
        for (const a of actions) healUnit(state, events, a.unit, 2);
        break;
      }

      case "TE-L13": {
        // Shobuj Bagan: First Harvest (turn 2, or 3 if revealed on turn 3).
        if (state.turn !== deferredTurn(loc)) break;
        const targets: CardInstance[] = [];
        for (const side of SIDES) {
          const target = lowestHp(unitsInLane(lane, side));
          if (target) targets.push(target);
        }
        if (targets.length === 0) break;
        pushEvent(state, events, {
          type: "LOCATION_TRIGGERED",
          message: `Shobuj Bagan's First Harvest strengthens the weakest Echo on each side`,
          data: { location: "TE-L13" },
        });
        for (const t of targets) {
          addMaxAndCurrentHp(state, events, t, 2);
        }
        break;
      }

      case "TE-L14": {
        // Jolbon: end of turn 4, each side's highest-current-HP Echo here takes
        // 1 direct damage per other friendly Echo here, capped at 3. Both
        // targets and amounts are selected from the same pre-effect snapshot.
        if (state.turn !== 4) break;
        const plan: Array<{ unit: CardInstance; damage: number }> = [];
        for (const side of SIDES) {
          const units = unitsInLane(lane, side);
          const top = highestHp(units);
          if (!top) continue;
          const damage = Math.min(units.length - 1, 3);
          if (damage > 0) plan.push({ unit: top, damage });
        }
        if (plan.length === 0) break;
        pushEvent(state, events, {
          type: "LOCATION_TRIGGERED",
          message: `Jolbon's Sinking Roots drains crowded lanes`,
          data: { location: "TE-L14" },
        });
        if (v3) {
          v3.directGroup(plan.map(({ unit, damage }) => ({ targetId: unit.instanceId, amount: damage })), "location");
          break;
        }
        const damaged: CardInstance[] = [];
        for (const p of plan) {
          const res = dealDamage(state, events, p.unit, p.damage, undefined);
          if (res.dealt > 0) damaged.push(p.unit);
        }
        triggerDamageReactions(state, events, damaged);
        break;
      }

      case "TE-L16": {
        // Dui Surjo: Twin Sun at end of turn 2/3 and again at end of turn 5.
        if (state.turn !== deferredTurn(loc) && state.turn !== 5) break;
        const targets: CardInstance[] = [];
        for (const side of SIDES) {
          const target = oldest(unitsInLane(lane, side));
          if (target) targets.push(target);
        }
        if (targets.length === 0) break;
        pushEvent(state, events, {
          type: "LOCATION_TRIGGERED",
          message: `Dui Surjo's Twin Sun pulses`,
          data: { location: "TE-L16" },
        });
        for (const t of targets) addMaxAndCurrentHp(state, events, t, 1);
        break;
      }

      case "TE-L17": {
        // Shila Bihar: end of turn 4, every surviving Echo here at full current
        // HP gains +1 max/current HP. Eligibility from a common pre-effect
        // snapshot (the targets list is collected before any mutation).
        if (state.turn !== 4) break;
        const targets: CardInstance[] = [];
        for (const side of SIDES) {
          for (const u of unitsInLane(lane, side)) {
            if (u.hp === u.maxHp) targets.push(u);
          }
        }
        if (targets.length === 0) break;
        pushEvent(state, events, {
          type: "LOCATION_TRIGGERED",
          message: `Shila Bihar's Ancient Harmony strengthens healthy Echoes`,
          data: { location: "TE-L17" },
        });
        for (const t of targets) addMaxAndCurrentHp(state, events, t, 1);
        break;
      }

      case "TE-L02": {
        // Shonar Teer: end of turn 6, each side with at least one living Echo
        // here gives its oldest character +1 max/current HP per empty friendly
        // slot (maximum +3). Resolves before final scoring.
        if (state.turn !== 6) break;
        for (const side of SIDES) {
          const units = unitsInLane(lane, side);
          if (units.length === 0) continue;
          const target = oldest(units);
          if (!target) continue;
          const gain = Math.min(4 - units.length, 3);
          if (gain <= 0) continue;
          pushEvent(state, events, {
            type: "LOCATION_TRIGGERED",
            actor: side,
            targetIds: [target.instanceId],
            message: `Shonar Teer's Open Horizon grants +${gain} max/current HP`,
            data: { location: "TE-L02", gain },
          });
          addMaxAndCurrentHp(state, events, target, gain);
        }
        break;
      }

      case "TE-L07": {
        // Golap Durbar: end of turn 6, each side whose surviving Echoes here
        // have 3+ distinct printed Energy costs gives its oldest character
        // +3 max/current HP. Tokens have no printed Energy and never count.
        if (state.turn !== 6) break;
        for (const side of SIDES) {
          const units = unitsInLane(lane, side);
          const costs = new Set<number>();
          for (const u of units) {
            const def = u.definitionId ? printedDefinition(state, u.definitionId, u.owner) : undefined;
            if (def) costs.add(def.energy);
          }
          if (costs.size < 3) continue;
          const target = oldest(units);
          if (!target) continue;
          pushEvent(state, events, {
            type: "LOCATION_TRIGGERED",
            actor: side,
            targetIds: [target.instanceId],
            message: `Golap Durbar's Royal Assembly grants +3 max/current HP`,
            data: { location: "TE-L07" },
          });
          addMaxAndCurrentHp(state, events, target, 3);
        }
        break;
      }

      case "TE-L18": {
        // Shomudro Bandar: end of turn 4, sides with 2+ Echoes here get +1 Energy on turn 5.
        if (state.turn !== 4) break;
        const sides: Side[] = [];
        for (const side of SIDES) {
          if (unitsInLane(lane, side).length >= 2) sides.push(side);
        }
        if (sides.length === 0) break;
        pushEvent(state, events, {
          type: "LOCATION_TRIGGERED",
          message: `Shomudro Bandar's Supply Convoy grants +1 Energy on turn 5`,
          data: { location: "TE-L18", sides },
        });
        for (const side of sides) {
          state.players[side].nextTurnBonusEnergy += 1;
        }
        break;
      }

      default:
        // Locations whose effects are hooks/passive/final-only are handled elsewhere.
        break;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Final-turn location effects — real HP changes (Combat V2 §9)        */
/* ------------------------------------------------------------------ */

export interface LaneBonus {
  GUARDIAN: number;
  SHADOW: number;
}

/**
 * Combat V2 §9/§11: Shonar Teer and Golap Durbar alter real HP via end-of-turn
 * effects (runLocationEndOfTurn), so lane score = surviving current HP with no
 * hidden score modifiers. Kept as a zero-valued hook for scoring/UI shape.
 */
export function computeFinalLocationBonuses(
  _state: MatchState,
): [LaneBonus, LaneBonus, LaneBonus] {
  const out: LaneBonus[] = [];
  for (const _lane of _state.lanes) {
    const bonus: LaneBonus = { GUARDIAN: 0, SHADOW: 0 };
    out.push(bonus);
  }
  return out as [LaneBonus, LaneBonus, LaneBonus];
}
