import type { Result, Side } from "../engine/types";
import { otherSide } from "../engine/helpers";
import type { PlaybackSpeed } from "../services/preferences";
import { SPEED_FACTOR } from "./combatPlayback";
import { SIDE_LABEL } from "../utils/describe";
import { english, type Text } from "../i18n/text";

export const conclusionStages = ["settle", "announcement", "fade"] as const;
export type ConclusionStage = (typeof conclusionStages)[number];
export interface MatchConclusion {
  stage: ConclusionStage;
  durations: [number, number, number, number];
  reduced: boolean;
}

export function presentConclusion(speed: PlaybackSpeed, reduced: boolean, concession: boolean): MatchConclusion | null {
  const factor = SPEED_FACTOR[speed];
  if (!factor) return null;
  const normal: MatchConclusion["durations"] = reduced
    ? (concession ? [90, 650, 180, 180] : [150, 850, 240, 220])
    : (concession ? [220, 960, 420, 350] : [500, 1700, 800, 500]);
  return { stage: "settle", durations: normal.map((duration) => duration / factor) as MatchConclusion["durations"], reduced };
}

export function outcomeTitle(result: Result, side: Side): "Victory" | "Defeat" | "Draw" {
  return result.winner === "DRAW" ? "Draw" : result.winner === side ? "Victory" : "Defeat";
}

export function outcomeSummary(result: Result, side: Side, t: Text = english): string {
  if (result.reason === "TIMEOUT") {
    return t(result.timedOutSide === side ? "You forfeited after missing consecutive turns." : "Your opponent forfeited after missing consecutive turns.");
  }
  if (result.reason === "CONCESSION") {
    return t(result.concededBy === side ? "You conceded the match." : "Your opponent conceded the match.");
  }
  const totals = result.locationPointsTiebreak;
  if (totals) {
    if (result.winner === "DRAW") return t("Both factions tied at {points} total location points.", { points: totals.GUARDIAN });
    const winner = result.winner;
    return t("{side} won the location-points tiebreaker, {winner} to {loser}.", {
      side: t(SIDE_LABEL[winner]), winner: totals[winner], loser: totals[otherSide(winner)],
    });
  }
  if (result.winner === "DRAW") return t("Both factions claimed the same number of locations.");
  const count = result.claimed[result.winner];
  return t(count === 1 ? "{side} claimed {count} location." : "{side} claimed {count} locations.", {
    side: t(SIDE_LABEL[result.winner]), count,
  });
}
