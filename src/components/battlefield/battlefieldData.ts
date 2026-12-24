import { getLocationDefinition } from "../../data/index";
import { getCharacterIdentity, getFactionCardDefinition } from "../../data/combatV3";
import { gameplayArt } from "../../data/gameplayArt";
import { deferredTurn } from "../../engine/locations";
import { characterArtworkUrl, locationArtworkUrl } from "../../data/artwork";
import type {
  CardDefinition,
  LocationDefinition,
  Phase,
  PublicLocation,
  PublicUnit,
  Side,
  V3CardDefinition,
} from "../../engine/types";
import { describeAbility } from "../../utils/describe";
import type { CharacterCardData, LocationCardData } from "../cards/types";

/** Labels match the existing end-to-end contracts (exact text). */
export const PHASE_LABEL: Record<Phase, string> = {
  REVEAL: "Reveal",
  PREPARE: "Prepare",
  PLAN: "Plan Phase",
  RESOLVE: "Resolving",
  END_TURN: "End of Turn",
  FINISHED: "Finished",
};

/** Placeholder data for face-down locations: no real name/art/ability leaks. */
export const HIDDEN_LOCATION_CARD: LocationCardData = {
  id: "hidden",
  name: "Hidden",
  artworkUrl: "",
  abilityName: "",
  abilityDescription: "",
};

/**
 * Inline placeholder art for summoned Blank Echo tokens. Tokens have no
 * original artwork; this keeps CharacterCard's frame/stats without a network
 * request or a generated asset file.
 */
export function blankEchoArtworkUrl(faction: Side): string {
  const glow = faction === "GUARDIAN" ? "#0f5e4a" : "#3b1a63";
  const edge = faction === "GUARDIAN" ? "#0a3d31" : "#22103d";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 300"><defs><radialGradient id="g" cx="50%" cy="36%" r="78%"><stop offset="0" stop-color="${glow}"/><stop offset="0.55" stop-color="${edge}"/><stop offset="1" stop-color="#07080c"/></radialGradient></defs><rect width="200" height="300" fill="url(#g)"/><g fill="none" stroke="#f5dfa1" stroke-opacity="0.3" stroke-width="2"><circle cx="100" cy="118" r="44"/><path d="M100 62c18 22 18 44 0 58-18-14-18-36 0-58z"/><path d="M54 132c25 5 40 21 46 40-25-2-40-17-46-40z"/><path d="M146 132c-25 5-40 21-46 40 25-2 40-17 46-40z"/></g><g fill="#f5dfa1" fill-opacity="0.22"><circle cx="38" cy="60" r="1.6"/><circle cx="162" cy="76" r="1.4"/><circle cx="48" cy="210" r="1.3"/><circle cx="156" cy="196" r="1.6"/><circle cx="124" cy="42" r="1.1"/></g></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** Build CharacterCard props from a definition, playing faction and optional board unit. */
export function characterCardData(
  def: CardDefinition | V3CardDefinition,
  faction: Side,
  unit?: Pick<PublicUnit, "attack" | "hp" | "maxHp">,
): CharacterCardData {
  const variant = "faction" in def ? def : undefined;
  const id = variant?.identityId ?? def.id;
  const identity = getCharacterIdentity(id);
  const art = variant?.artworkUrl ?? characterArtworkUrl(id, faction);
  return {
    id,
    name: identity?.name ?? id,
    faction,
    artworkUrl: art ?? blankEchoArtworkUrl(faction),
    energy: def.energy,
    attack: unit ? unit.attack : def.attack,
    hp: unit ? unit.hp : def.hp,
    maxHp: unit ? unit.maxHp : def.hp,
    abilityName: def.ability.name,
    abilityDescription: "description" in def.ability ? def.ability.description : describeAbility(def.ability),
    lore: identity?.inspiration.split(";")[0],
    ...(variant && { rules: "V3" as const, role: variant.role, timings: variant.ability.timings.map((timing) => ({
      ON_DEPLOY: "On deploy", COMBAT_START: "Combat start", ON_DAMAGE_SURVIVED: "Damage reaction", END_OF_TURN: "End of turn",
    })[timing]).join(" · ") }),
  };
}

/** CharacterCard data for a deployed public unit (dynamic Attack/HP; tokens supported). */
export function cardDataForUnit(unit: PublicUnit): CharacterCardData {
  const faction = unit.owner;
  if (unit.definitionId === null) {
    const name = unit.combat && faction === "SHADOW" ? "Shadow Echo" : "Blank Echo";
    return {
      id: "BLANK-ECHO",
      name,
      faction,
      artworkUrl: gameplayArt(faction === "GUARDIAN" ? "tokens/blank-echo-guardian.webp" : "tokens/blank-echo-shadow.webp") ?? blankEchoArtworkUrl(faction),
      energy: 0,
      attack: unit.attack,
      hp: unit.hp,
      maxHp: unit.maxHp,
      abilityName: name,
      abilityDescription:
        "A summoned Echo token with no printed Energy cost and no entry ability. It occupies one slot and counts as an ally for abilities and lane scores.",
    };
  }
  const def = getFactionCardDefinition(unit.definitionId, faction, unit.variantId ? "V3" : undefined);
  if (!def) {
    return {
      id: unit.definitionId,
      name: "Unknown Echo",
      faction,
      artworkUrl: gameplayArt(faction === "GUARDIAN" ? "tokens/blank-echo-guardian.webp" : "tokens/blank-echo-shadow.webp") ?? blankEchoArtworkUrl(faction),
      energy: 0,
      attack: unit.attack,
      hp: unit.hp,
      maxHp: unit.maxHp,
      abilityName: "Unknown",
      abilityDescription: "This Echo definition is not part of the current content set.",
    };
  }
  return characterCardData(def, faction, unit);
}

/** CharacterCard data for a card still in hand or queued (printed stats). */
export function cardDataForDefinitionId(definitionId: string, faction: Side, rules?: "V3"): CharacterCardData | null {
  const def = getFactionCardDefinition(definitionId, faction, rules);
  if (!def) return null;
  return characterCardData(def, faction);
}

/** Location definition for a revealed lane only. Never resolves hidden lanes. */
export function revealedLocationDefinition(loc: PublicLocation): LocationDefinition | undefined {
  if (!loc.revealed || !loc.definitionId) return undefined;
  return getLocationDefinition(loc.definitionId);
}

export function locationSchedule(loc: PublicLocation): number[] {
  switch (revealedLocationDefinition(loc)?.handler) {
    case "TE-L02":
    case "TE-L07": return [6];
    case "TE-L04":
    case "TE-L13": return [deferredTurn(loc)];
    case "TE-L06":
    case "TE-L14":
    case "TE-L17":
    case "TE-L18": return [4];
    case "TE-L12": return [3];
    case "TE-L16": return [deferredTurn(loc), 5];
    default: return [];
  }
}

/** Build LocationCard props for a revealed location definition. */
export function locationCardData(def: LocationDefinition): LocationCardData {
  const art = locationArtworkUrl(def.id);
  return {
    id: def.id,
    name: def.name,
    artworkUrl: art ?? "",
    abilityName: def.abilityName,
    abilityDescription: def.description,
  };
}
