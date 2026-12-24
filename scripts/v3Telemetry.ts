import { getLaneScores } from "../src/engine/scoring";
import type { GameEvent, MatchState } from "../src/engine/types";

export function locationLeads(state: MatchState) {
  const scores = getLaneScores(state);
  return new Map(state.lanes.map(({ lane, location }) => [
    location.definitionId, Math.sign(scores.GUARDIAN[lane] - scores.SHADOW[lane]),
  ]));
}

export function locationTransition(before: number, after: number) {
  if (before === after) return "unchanged";
  if (before === 0) return "neutralGain";
  if (after === 0) return "neutralLoss";
  return "reversal";
}

export type DeathPhase = "preEntryDeath" | "postEntryPreBasicDeath" | "basicDeath" | "reactionDeath" | "endTurnDeath";

export function classifyDeath(pendingEntry: boolean, step: "entry" | "basic" | "endTurn", cause: GameEvent["data"], reaction = false) {
  const phase: DeathPhase = pendingEntry ? "preEntryDeath"
    : cause?.cause === "basic-combat" ? "basicDeath"
    : reaction ? "reactionDeath"
    : step === "endTurn" ? "endTurnDeath" : "postEntryPreBasicDeath";
  return phase;
}
