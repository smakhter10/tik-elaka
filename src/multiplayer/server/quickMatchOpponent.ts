import { chooseNormalPlan } from "../../ai/normalBot";
import { getPlayerView } from "../../engine/gameState";
import { createCommandId } from "../helpers";
import type { MatchStore, ServerMatchSnapshot } from "./store";

// Reserved, non-authenticating IDs seeded by the Quick Match migration.
export function isQuickMatchOpponent(playerId: string): boolean {
  return /^14952d8e-8ccd-4fbd-b63f-0000000000(?:0[1-9]|1[0-2])$/i.test(playerId);
}

export function fallbackSeat(snapshot: ServerMatchSnapshot) {
  return snapshot.match.matchType === "MATCHMAKING"
    ? snapshot.seats.find((seat) => isQuickMatchOpponent(seat.playerId)) : undefined;
}

export async function lockFallbackPlan(store: MatchStore, snapshot: ServerMatchSnapshot, nowIso: string) {
  const seat = fallbackSeat(snapshot);
  if (!seat || snapshot.match.status !== "PLANNING") return false;
  const { matchId, currentTurn, stateRevision } = snapshot.match;
  if (snapshot.submissions.some((row) => row.playerId === seat.playerId && row.turnNumber === currentTurn && row.locked)) return true;
  const view = getPlayerView(snapshot.state, seat.faction);
  const { plays } = chooseNormalPlan(view, snapshot.state.seed ^ currentTurn);
  const locked = await store.lockSubmission({
    matchId, playerId: seat.playerId, turnNumber: currentTurn, expectedRevision: stateRevision,
    actions: plays, commandId: createCommandId(), nowIso,
  });
  return locked.status === "REJECT" ? locked.error === "SUBMISSION_LOCKED" : locked.bothLocked;
}
