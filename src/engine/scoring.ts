import type { LaneIndex, MatchState, Result, ResultLane, Side } from "./types";
import { laneBaseScore, laneHpTotal, otherSide } from "./helpers";
import { computeFinalLocationBonuses } from "./locations";

export type LaneScores = Record<Side, [number, number, number]>;

/** Current in-play lane scores: sum of current Power of surviving Echoes. */
export function getLaneScores(state: MatchState): LaneScores {
  return {
    GUARDIAN: [
      laneBaseScore(state, "GUARDIAN", 0),
      laneBaseScore(state, "GUARDIAN", 1),
      laneBaseScore(state, "GUARDIAN", 2),
    ],
    SHADOW: [
      laneBaseScore(state, "SHADOW", 0),
      laneBaseScore(state, "SHADOW", 1),
      laneBaseScore(state, "SHADOW", 2),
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
    const guardianBaseScore = laneBaseScore(state, "GUARDIAN", laneIndex);
    const shadowBaseScore = laneBaseScore(state, "SHADOW", laneIndex);
    const guardianBonus = bonuses[laneIndex].GUARDIAN;
    const shadowBonus = bonuses[laneIndex].SHADOW;
    const guardianScore = guardianBaseScore + guardianBonus;
    const shadowScore = shadowBaseScore + shadowBonus;
    const guardianHp = laneHpTotal(state, "GUARDIAN", laneIndex);
    const shadowHp = laneHpTotal(state, "SHADOW", laneIndex);

    let claimedBy: Side | "NEUTRAL" = "NEUTRAL";
    if (guardianScore > shadowScore) claimedBy = "GUARDIAN";
    else if (shadowScore > guardianScore) claimedBy = "SHADOW";
    else if (guardianHp > shadowHp) claimedBy = "GUARDIAN";
    else if (shadowHp > guardianHp) claimedBy = "SHADOW";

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
  let winner: Side | "DRAW";
  if (claimed.GUARDIAN >= 2) winner = "GUARDIAN";
  else if (claimed.SHADOW >= 2) winner = "SHADOW";
  else if (claimed.GUARDIAN > claimed.SHADOW) winner = "GUARDIAN";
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
