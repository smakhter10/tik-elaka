import type { CardInstance, GameEvent, MatchState, Side } from "./types";
import { findUnit, pushEvent, removeUnit, unitLabel } from "./helpers";
import { getLocationDefinition } from "../data/index";

export interface DamageResult {
  attempted: number;
  prevented: number;
  dealt: number;
  died: boolean;
  survived: boolean;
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
    data: { reason: "damage" },
  });

  if (after === 0) {
    result.died = true;
    result.survived = false;
    removeUnit(state, events, target);
  } else {
    result.survived = true;
  }
  return result;
}
