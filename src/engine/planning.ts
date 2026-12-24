/**
 * Pure planning helpers derived from the redacted PlayerView plus the human's
 * own private plan (card instance -> definition -> lane).
 *
 * These helpers never mutate state and mirror the engine's plan validator
 * (energy budget + 4 slots per side per lane, including queued/reserved
 * plays). The engine remains the authority: every actual action still goes
 * through applyCommand and its validator.
 */
import type { LaneIndex, PlayerView } from "./types";
import { getFactionCardDefinition } from "../data/combatV3";

export interface PlanEntry {
  cardInstanceId: string;
  lane: LaneIndex;
  definitionId: string;
}

export interface PlanningEnergy {
  budget: number;
  spent: number;
  remaining: number;
}

export interface LaneLegality {
  lane: LaneIndex;
  legal: boolean;
  reason: string | null;
  freeSlots: number;
}

export interface ReservedSlot {
  slot: number;
  item: PlanEntry;
  /** 1-based play order across the whole plan. */
  order: number;
}

export const SLOTS_PER_SIDE_PER_LANE = 4;
export const LANE_COUNT = 3;

/** Total printed Energy cost of a plan. */
export function planCost(
  plan: readonly Pick<PlanEntry, "definitionId">[], side: PlayerView["side"] = "GUARDIAN", rules?: PlayerView["rules"],
): number {
  let total = 0;
  for (const item of plan) {
    total += getFactionCardDefinition(item.definitionId, side, rules)?.energy ?? 0;
  }
  return total;
}

/**
 * Planning Energy: the turn budget and what remains after the currently
 * queued plays. Once the plan is locked the engine has already deducted the
 * committed cost from `view.energy`, so no second subtraction is applied.
 */
export function planningEnergy(
  view: PlayerView,
  plan: readonly Pick<PlanEntry, "definitionId">[],
): PlanningEnergy {
  const budget = view.energy[view.side];
  const editable = view.phase === "PLAN" && !view.locked[view.side];
  if (!editable) return { budget, spent: 0, remaining: budget };
  const spent = planCost(plan, view.side, view.rules);
  return { budget, spent, remaining: Math.max(0, budget - spent) };
}

function occupiedSlots(view: PlayerView, side: PlayerView["side"], lane: LaneIndex): number {
  return view.lanes[lane].units[side].filter((unit) => unit !== null).length;
}

/** Whether a hand card may be queued into each lane right now. */
export function getLaneLegality(
  view: PlayerView,
  plan: readonly PlanEntry[],
  cardInstanceId: string | null,
): [LaneLegality, LaneLegality, LaneLegality] {
  const card =
    cardInstanceId === null
      ? undefined
      : view.hand.find((h) => h.instanceId === cardInstanceId);
  const def = card ? getFactionCardDefinition(card.definitionId, view.side, view.rules) : undefined;
  const queued = plan.some((p) => p.cardInstanceId === cardInstanceId);
  const { remaining } = planningEnergy(view, plan);

  let baseReason: string | null = null;
  if (view.phase !== "PLAN") baseReason = "Not in planning phase";
  else if (view.locked[view.side]) baseReason = "Plan is locked";
  else if (!card || !def) baseReason = "Card not in hand";
  else if (queued) baseReason = "Card is already queued";

  const lanes = [0, 1, 2] as const;
  const result = lanes.map((lane) => {
    const occupied = occupiedSlots(view, view.side, lane);
    const queuedHere = plan.filter((p) => p.lane === lane).length;
    const freeSlots = Math.max(0, SLOTS_PER_SIDE_PER_LANE - occupied - queuedHere);
    let reason: string | null = baseReason;
    if (!reason && def && def.energy > remaining) reason = "Not enough Energy";
    if (!reason && freeSlots <= 0) reason = "Location is full";
    return { lane, legal: reason === null, reason, freeSlots };
  });
  return result as [LaneLegality, LaneLegality, LaneLegality];
}

/**
 * Map queued/committed plays onto the free physical slots they will occupy
 * when they resolve (the engine deploys into the first free slot in order).
 */
export function getReservedSlots(
  view: PlayerView,
  plan: readonly PlanEntry[],
  side: PlayerView["side"] = view.side,
): Record<LaneIndex, ReservedSlot[]> {
  const result: Record<LaneIndex, ReservedSlot[]> = { 0: [], 1: [], 2: [] };
  const freeByLane: Record<LaneIndex, number[]> = { 0: [], 1: [], 2: [] };
  for (const lane of [0, 1, 2] as const) {
    const units = view.lanes[lane].units[side];
    for (let slot = 0; slot < units.length; slot++) {
      if (units[slot] === null) freeByLane[lane].push(slot);
    }
  }
  plan.forEach((item, index) => {
    const free = freeByLane[item.lane];
    const slot = free.shift();
    if (slot !== undefined) {
      result[item.lane].push({ slot, item, order: index + 1 });
    }
  });
  return result;
}

/** Free slot indexes on one side of one lane, in physical slot order. */
export function freeSlotsFor(
  view: PlayerView,
  side: PlayerView["side"],
  lane: LaneIndex,
): number[] {
  const units = view.lanes[lane].units[side];
  const free: number[] = [];
  for (let slot = 0; slot < units.length; slot++) {
    if (units[slot] === null) free.push(slot);
  }
  return free;
}
