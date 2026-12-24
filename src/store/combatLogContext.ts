import { revealedLocationName } from "../engine/gameState";
import { findUnit } from "../engine/helpers";
import type { GameEvent, LaneIndex, MatchState, Side } from "../engine/types";

export interface CombatLogContext {
  lane?: LaneIndex;
  locationName?: string;
  targetOwners?: Side[];
}

/** Read only board occupants that are already public at the time of this event. */
export function combatLogContext(state: MatchState, event: GameEvent): CombatLogContext {
  const publicUnit = (id: string) =>
    findUnit(state, id)?.unit ?? state.removed.find((unit) => unit.instanceId === id);
  const targets = (event.targetIds ?? []).flatMap((id) => publicUnit(id) ?? []);
  const source = event.sourceId ? publicUnit(event.sourceId) : undefined;
  const explicitLane = event.data?.lane ?? event.data?.to;
  const targetLane = targets[0]?.lane;
  const sameLane = targets.every((unit) => unit.lane === targetLane);
  const lane = explicitLane === 0 || explicitLane === 1 || explicitLane === 2
    ? explicitLane : targets.length ? (sameLane ? targetLane : undefined) : source?.lane;
  const owners = [...new Set(targets.map((unit) => unit.owner))];
  return {
    lane,
    locationName: lane === undefined ? undefined : revealedLocationName(state, lane) ?? undefined,
    targetOwners: owners.length ? owners : undefined,
  };
}
