import type { MatchState, PlannedPlay, Side, ValidationResult } from "./types";
import { occupantsCount, reservationsFor } from "./helpers";
import { printedDefinition } from "./v3Rules";

/** Validate a full ordered plan for one side during the PLAN phase. */
export function validatePlan(
  state: MatchState,
  side: Side,
  plays: readonly PlannedPlay[],
): ValidationResult {
  const errors: string[] = [];
  if (state.phase !== "PLAN") {
    errors.push("Not in planning phase");
    return { ok: false, errors };
  }
  const player = state.players[side];
  if (player.locked) {
    errors.push("Plan is already locked");
    return { ok: false, errors };
  }

  const seen = new Set<string>();
  let energyCost = 0;
  const perLane: [number, number, number] = [0, 0, 0];

  for (const play of plays) {
    if (play.lane !== 0 && play.lane !== 1 && play.lane !== 2) {
      errors.push(`Invalid lane ${String(play.lane)}`);
      continue;
    }
    if (seen.has(play.cardInstanceId)) {
      errors.push(`Duplicate card in plan: ${play.cardInstanceId}`);
      continue;
    }
    seen.add(play.cardInstanceId);

    const handCard = player.hand.find((h) => h.instanceId === play.cardInstanceId);
    if (!handCard) {
      errors.push(`Card not in hand: ${play.cardInstanceId}`);
      continue;
    }
    const def = printedDefinition(state, handCard.definitionId, side);
    if (!def) {
      errors.push(`Unknown card definition: ${handCard.definitionId}`);
      continue;
    }
    energyCost += def.energy;
    perLane[play.lane] += 1;
  }

  if (energyCost > player.energy) {
    errors.push(`Insufficient Energy: need ${energyCost}, have ${player.energy}`);
  }

  for (const lane of [0, 1, 2] as const) {
    const occupants = occupantsCount(state.lanes[lane], side);
    const reservations = reservationsFor(state, side, lane);
    const capacity = 4 - occupants - reservations;
    if (perLane[lane] > capacity) {
      errors.push(
        `Lane ${lane + 1} capacity exceeded: planned ${perLane[lane]}, available ${Math.max(0, capacity)}`,
      );
    }
  }

  return { ok: errors.length === 0, errors };
}

export function isPermutationOfQueue(
  queue: readonly PlannedPlay[],
  cardInstanceIds: readonly string[],
): boolean {
  if (queue.length !== cardInstanceIds.length) return false;
  const a = queue.map((q) => q.cardInstanceId).sort();
  const b = cardInstanceIds.slice().sort();
  return a.every((id, i) => id === b[i]);
}
