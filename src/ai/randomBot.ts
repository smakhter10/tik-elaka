import type { LaneIndex, PlannedPlay, PlayerView } from "../engine/types";
import { getFactionCardDefinition } from "../data/combatV3";
import { nextRandom, shuffle } from "../engine/rng";
import { otherSide } from "../engine/helpers";

export interface BotPlan {
  plays: PlannedPlay[];
  rngState: number;
}

function laneCapacity(view: PlayerView, lane: LaneIndex): number {
  const occ = view.lanes[lane].units[view.side].filter((u) => u !== null).length;
  return 4 - occ;
}

/**
 * Random legal-plan bot: plays a random subset of affordable hand cards into
 * random lanes with capacity. Deterministic given (view, rngState).
 */
export function chooseRandomPlan(view: PlayerView, rngState: number): BotPlan {
  if (view.phase !== "PLAN" || view.locked[view.side]) return { plays: [], rngState };
  let rng = rngState;
  const shuffled = shuffle(view.hand, rng);
  rng = shuffled.state;
  const capacity: [number, number, number] = [
    laneCapacity(view, 0),
    laneCapacity(view, 1),
    laneCapacity(view, 2),
  ];
  let energy = view.energy[view.side];
  const plays: PlannedPlay[] = [];
  const identities = new Set<string>();

  for (const handCard of shuffled.items) {
    const def = getFactionCardDefinition(handCard.definitionId, view.side, view.rules);
    if (!def) continue;
    if (view.rules && identities.has(handCard.definitionId)) continue;
    if (def.energy > energy) continue;
    const open: LaneIndex[] = [];
    for (const lane of [0, 1, 2] as LaneIndex[]) {
      if (capacity[lane] > 0) open.push(lane);
    }
    if (open.length === 0) break;
    const r = nextRandom(rng);
    rng = r.state;
    const lane = open[Math.floor(r.value * open.length)] as LaneIndex;
    plays.push({ cardInstanceId: handCard.instanceId, lane });
    identities.add(handCard.definitionId);
    capacity[lane] -= 1;
    energy -= def.energy;
  }

  return { plays, rngState: rng };
}

export { otherSide };
