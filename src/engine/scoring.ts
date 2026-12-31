import type { LaneIndex, MatchState, Result, ResultLane, Side } from "./types";
import { laneHpTotal, otherSide } from "./helpers";
import { computeFinalLocationBonuses } from "./locations";
import { usesV3 } from "./v3Rules";

export type LaneScores = Record<Side, [number, number, number]>;

/**
 * Current in-play lane scores (Combat V2 §9): sum of current HP of all living
 * friendly occupants, including tokens. Attack and printed HP are not score
 * components.
 */
export function getLaneScores(state: MatchState): LaneScores {
  return {
    GUARDIAN: [
      laneHpTotal(state, "GUARDIAN", 0),
      laneHpTotal(state, "GUARDIAN", 1),
      laneHpTotal(state, "GUARDIAN", 2),
    ],
    SHADOW: [
      laneHpTotal(state, "SHADOW", 0),
      laneHpTotal(state, "SHADOW", 1),
      laneHpTotal(state, "SHADOW", 2),
    ],
  };
}

export function computeLaneResults(state: MatchState): {
  lanes: ResultLane[];
  claimed: Record<Side, number>;
} {
  const bonuses = computeFinalLocationBonuses(state);
  const lanes: ResultLane[] = [];
  const claimed: Record<Side, number> = { GUARDIAN: 0, SHADOW: 0 };

  for (const laneIndex of [0, 1, 2] as LaneIndex[]) {
    // Base score = surviving-HP sum. guardianHp/shadowHp are kept for UI
    // compatibility and are now equal to the base scores.
    const guardianBaseScore = laneHpTotal(state, "GUARDIAN", laneIndex);
    const shadowBaseScore = laneHpTotal(state, "SHADOW", laneIndex);
    const guardianBonus = bonuses[laneIndex].GUARDIAN;
    const shadowBonus = bonuses[laneIndex].SHADOW;
    const guardianScore = guardianBaseScore + guardianBonus;
    const shadowScore = shadowBaseScore + shadowBonus;
    const guardianHp = guardianBaseScore;
    const shadowHp = shadowBaseScore;

    // §9: greater HP claims the lane; equal values (including 0–0) are neutral.
    // An equal lane stays neutral even if the match uses a points tiebreaker.
    let claimedBy: Side | "NEUTRAL" = "NEUTRAL";
    if (guardianScore > shadowScore) claimedBy = "GUARDIAN";
    else if (shadowScore > guardianScore) claimedBy = "SHADOW";

    if (claimedBy !== "NEUTRAL") claimed[claimedBy]++;

    lanes.push({
      lane: laneIndex,
      guardianBaseScore,
      shadowBaseScore,
      guardianBonus,
      shadowBonus,
      guardianScore,
      shadowScore,
      guardianHp,
      shadowHp,
      claimedBy,
    });
  }

  return { lanes, claimed };
}

export function resolveFinalScores(state: MatchState): Result {
  const { lanes, claimed } = computeLaneResults(state);
  const result: Result = { winner: leadingSide(claimed), reason: "LANES", lanes, claimed };
  if (result.winner === "DRAW" && usesV3(state)) {
    const totals: Record<Side, number> = { GUARDIAN: 0, SHADOW: 0 };
    for (const lane of lanes) {
      totals.GUARDIAN += lane.guardianScore;
      totals.SHADOW += lane.shadowScore;
    }
    result.locationPointsTiebreak = totals;
    result.winner = leadingSide(totals);
  }
  return result;
}

function leadingSide(scores: Record<Side, number>): Side | "DRAW" {
  if (scores.GUARDIAN > scores.SHADOW) return "GUARDIAN";
  if (scores.SHADOW > scores.GUARDIAN) return "SHADOW";
  return "DRAW";
}

export function makeConcessionResult(state: MatchState, concededBy: Side): Result {
  const { lanes, claimed } = computeLaneResults(state);
  return {
    winner: otherSide(concededBy),
    reason: "CONCESSION",
    lanes,
    claimed,
    concededBy,
  };
}
