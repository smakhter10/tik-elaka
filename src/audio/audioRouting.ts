import type { GameEvent, PlayerView, Side } from "../engine/types";
import type { CombatFrame } from "../store/combatPlayback";
import type { SoundId } from "./assets";
import { immuneTargets } from "../store/abilityPresentation";

function eventSound(event: GameEvent, side: Side): SoundId | undefined {
  switch (event.type) {
    case "CARD_DEPLOYED": return "deploy";
    case "ATTACK_POOL": return Number(event.data?.amount) > 0 ? "attack" : undefined;
    case "HP_CHANGED": {
      if (event.before === undefined || event.after === undefined || event.before === event.after) return;
      if (event.after < event.before) return "damage";
      if (event.data?.reason === "max-hp") return "buff";
      if (event.data?.reason === "heal") return "heal";
      return;
    }
    case "DAMAGE_PREVENTED":
      return (event.before ?? 0) > (event.after ?? 0) ? "block" : undefined;
    case "DAMAGE_RESOLVED": return immuneTargets(event).length ? "block" : undefined;
    case "SHIELD_CHANGED":
    case "WARD_CHANGED": return event.data?.action === "applied" ? "protection" : undefined;
    case "REACTIVATED": return "buff";
    case "POWER_CHANGED": {
      if (event.data?.reason === "expiry") return;
      if (event.before === undefined || event.after === undefined || event.before === event.after) return;
      return event.after > event.before ? "buff" : "debuff";
    }
    case "ABILITY_TRIGGERED":
    case "LOCATION_TRIGGERED": return "ability";
    case "CHARACTER_REMOVED": return "destroy";
    case "CHARACTER_MOVED": return "move";
    case "TOKEN_SUMMONED": return "summon";
    case "CARD_DRAWN": return event.actor === side ? "draw" : undefined;
    case "ENERGY_CHANGED":
      return event.actor === side && Number(event.data?.bonus) > 0 ? "energy" : undefined;
    case "LOCATION_REVEALED": return "reveal";
    default: return;
  }
}

export function protectionRevealed(view: PlayerView, previous: PlayerView | null): boolean {
  return view.lanes.some(({ lane, location }) => location.revealed &&
    !previous?.lanes[lane].location.revealed &&
    (location.definitionId === "TE-L08" || location.definitionId === "TE-L09"));
}

/** Only read the same visible state that drives the ward and immunity badge. */
function protectedUnits(view: PlayerView): Set<string> {
  const active = new Set<string>();
  for (const lane of view.lanes) {
    const location = lane.location;
    if (!location.revealed) continue;
    for (const side of ["GUARDIAN", "SHADOW"] as const) {
      const protectedHere = location.definitionId === "TE-L09" ||
        (location.definitionId === "TE-L08" && location.counters[side] === 0);
      if (protectedHere) {
        for (const unit of lane.units[side]) {
          if (unit && unit.hp > 0) active.add(unit.instanceId);
        }
      }
    }
  }
  return active;
}

export function combatSounds(
  frame: CombatFrame,
  previous: PlayerView | null,
  afterEventId: number,
): SoundId[] {
  const cues = new Set<SoundId>();
  for (const event of frame.events) {
    if (event.id <= afterEventId || (event.privateTo && event.privateTo !== frame.view.side)) continue;
    const cue = eventSound(event, frame.view.side);
    if (cue) cues.add(cue);
    if (event.type === "ABILITY_TRIGGERED" && event.data?.trigger === "ON_DAMAGE_SURVIVED") cues.add("attack");
  }
  if (previous && frame.events.some((event) => event.id > afterEventId)) {
    const previouslyProtected = protectedUnits(previous);
    if (protectionRevealed(frame.view, previous) ||
        [...protectedUnits(frame.view)].some((id) => !previouslyProtected.has(id))) cues.add("protection");
  }
  return [...cues];
}
