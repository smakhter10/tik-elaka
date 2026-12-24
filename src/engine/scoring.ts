import type { LaneIndex, MatchState, Result, ResultLane, Side } from "./types";
import { laneHpTotal, otherSide } from "./helpers";
import { computeFinalLocationBonuses } from "./locations";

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
    // No tiebreaks of any kind.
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
  // §9: higher claimed-location count wins (including 1–0); equal counts draw.
  let winner: Side | "DRAW";
  if (claimed.GUARDIAN > claimed.SHADOW) winner = "GUARDIAN";
  else if (claimed.SHADOW > claimed.GUARDIAN) winner = "SHADOW";
  else winner = "DRAW";
  return { winner, reason: "LANES", lanes, claimed };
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
