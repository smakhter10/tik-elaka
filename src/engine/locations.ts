import type {
  CardInstance,
  GameEvent,
  LaneIndex,
  MatchState,
  Side,
} from "./types";
import {
  SIDES,
  addMaxAndCurrentHp,
  addPower,
  drawCards,
  healUnit,
  laneBaseScore,
  pushEvent,
  sortByOldest,
  unitLabel,
  unitsInLane,
  getCardDef,
} from "./helpers";
import { moveUnitToLane } from "./movement";
import { getLocationDefinition } from "../data/index";

function handlerOf(state: MatchState, lane: LaneIndex): string | null {
  const loc = state.lanes[lane].location;
  if (!loc.revealed) return null;
  return getLocationDefinition(loc.definitionId)?.handler ?? null;
}

/** Scheduled "turn 2" event: end of turn 2 if revealed by then, else end of turn 3. */
function deferredTurn(loc: { revealTurn: number }): number {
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

function highestPower(units: CardInstance[]): CardInstance | null {
  let best: CardInstance | null = null;
  for (const u of units) {
    if (
      !best ||
      u.power > best.power ||
      (u.power === best.power && u.deploymentSequence < best.deploymentSequence)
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
        message: `Meghshikhor's Above the Clouds grants +2 Power`,
        data: { location: "TE-L15" },
      });
      addPower(state, events, unit, 2, "Above the Clouds");
    }
  }
}

/* ------------------------------------------------------------------ */
/* Origin post-play trigger (after entry resolves)                     */
/* ------------------------------------------------------------------ */

export function applyPostEntryPlayHook(
  state: MatchState,
  events: GameEvent[],
  unit: CardInstance,
  originLane: LaneIndex,
  side: Side,
  printedEnergy: number,
): void {
  const handler = handlerOf(state, originLane);
  if (handler !== "TE-L05") return;
  const loc = state.lanes[originLane].location;
  // Jadubazar: first printed Energy 2 Echo per side played here draws 1.
  if (printedEnergy === 2 && loc.counters[side] === 0) {
    loc.counters[side] = 1;
    pushEvent(state, events, {
      type: "LOCATION_TRIGGERED",
      actor: side,
      targetIds: [unit.instanceId],
      message: `Jadubazar's One More Plate draws a card after entry resolves`,
      data: { location: "TE-L05" },
    });
    drawCards(state, events, side, 1);
  }
}

/* ------------------------------------------------------------------ */
/* End-of-turn location effects (physical left-to-right)               */
/* ------------------------------------------------------------------ */

export function runLocationEndOfTurn(state: MatchState, events: GameEvent[]): void {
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
        if (laneBaseScore(state, "GUARDIAN", laneIndex) !== laneBaseScore(state, "SHADOW", laneIndex)) {
          break;
        }
        const gTarget = oldest(g);
        const sTarget = oldest(s);
        pushEvent(state, events, {
          type: "LOCATION_TRIGGERED",
          message: `Bijoy Arena's Crowd Roar empowers the oldest Echo on each side`,
          data: { location: "TE-L06" },
        });
        if (gTarget) addPower(state, events, gTarget, 2, "Crowd Roar");
        if (sTarget) addPower(state, events, sTarget, 2, "Crowd Roar");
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
          addPower(state, events, t, 1, "First Harvest");
          addMaxAndCurrentHp(state, events, t, 2);
        }
        break;
      }

      case "TE-L14": {
        // Jolbon: end of turn 4, highest-Power Echo loses 1 per other friendly Echo here (max 3).
        if (state.turn !== 4) break;
        const plan: Array<{ unit: CardInstance; reduction: number }> = [];
        for (const side of SIDES) {
          const units = unitsInLane(lane, side);
          const top = highestPower(units);
          if (!top) continue;
          const others = units.length - 1;
          const reduction = Math.min(others, 3);
          if (reduction > 0) plan.push({ unit: top, reduction });
        }
        if (plan.length === 0) break;
        pushEvent(state, events, {
          type: "LOCATION_TRIGGERED",
          message: `Jolbon's Sinking Roots drains crowded lanes`,
          data: { location: "TE-L14" },
        });
        for (const p of plan) addPower(state, events, p.unit, -p.reduction, "Sinking Roots");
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
        for (const t of targets) addPower(state, events, t, 1, "Twin Sun");
        break;
      }

      case "TE-L17": {
        // Shila Bihar: end of turn 4, every Echo here at full HP gains +1 Power.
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
          message: `Shila Bihar's Ancient Harmony empowers healthy Echoes`,
          data: { location: "TE-L17" },
        });
        for (const t of targets) addPower(state, events, t, 1, "Ancient Harmony");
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
/* Final scoring location bonuses (never mutate card Power)            */
/* ------------------------------------------------------------------ */

export interface LaneBonus {
  GUARDIAN: number;
  SHADOW: number;
}

export function computeFinalLocationBonuses(
  state: MatchState,
): [LaneBonus, LaneBonus, LaneBonus] {
  const out: LaneBonus[] = [];
  for (const lane of state.lanes) {
    const bonus: LaneBonus = { GUARDIAN: 0, SHADOW: 0 };
    const loc = lane.location;
    const handler = loc.revealed
      ? getLocationDefinition(loc.definitionId)?.handler ?? null
      : null;

    if (handler === "TE-L02") {
      // Shonar Teer: +1 per empty friendly slot if at least one Echo here.
      for (const side of SIDES) {
        const occ = unitsInLane(lane, side).length;
        if (occ >= 1) bonus[side] += 4 - occ;
      }
    } else if (handler === "TE-L07") {
      // Golap Durbar: +3 if 3+ distinct printed Energy costs among surviving Echoes.
      for (const side of SIDES) {
        const costs = new Set<number>();
        for (const u of unitsInLane(lane, side)) {
          const def = getCardDef(u);
          if (def) costs.add(def.energy);
        }
        if (costs.size >= 3) bonus[side] += 3;
      }
    }
    out.push(bonus);
  }
  return out as [LaneBonus, LaneBonus, LaneBonus];
}
