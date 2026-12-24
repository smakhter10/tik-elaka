import variants from "./characters.v3.json";
import { CHARACTERS, getCardDefinition } from "./index";
import { CHARACTER_ARTWORK } from "./artwork";
import type {
  CharacterIdentity,
  Side,
  V3AbilityDefinition,
  V3CardDefinition,
  V3DefinitionId,
} from "../engine/types";

export const V3_IDENTITIES: readonly CharacterIdentity[] = CHARACTERS.map(({ id, name, inspiration }) => {
  // Existing character records store the displayed lore and category in this field.
  const [lore, category] = inspiration.split(";").map((part) => part.trim());
  return {
    id, name, inspiration, lore, category,
    artwork: {
      GUARDIAN: CHARACTER_ARTWORK.GUARDIAN[id] ?? null,
      SHADOW: CHARACTER_ARTWORK.SHADOW[id] ?? null,
    },
  };
});

const identities = new Map(V3_IDENTITIES.map((identity) => [identity.id, identity]));
const factionSuffix = { GUARDIAN: "guardian", SHADOW: "shadow" } as const;

export function getCharacterIdentity(id: string): CharacterIdentity | undefined {
  return identities.get(id);
}

function variantId(identityId: string, faction: Side): V3DefinitionId {
  return `${identityId}:${factionSuffix[faction]}`;
}

type CatalogRow = Omit<V3CardDefinition, "id" | "artworkUrl" | "ability"> & {
  readonly ability: Omit<V3AbilityDefinition, "id">;
};

// The row-to-sheet comparison in tests/data/combatV3.test.ts checks this JSON contract.
export const V3_BASELINE_CHARACTERS: readonly V3CardDefinition[] = (variants as readonly CatalogRow[]).map((row) => {
  const id = variantId(row.identityId, row.faction);
  const artworkUrl = identities.get(row.identityId)?.artwork[row.faction];
  if (!artworkUrl) throw new Error(`No faction artwork for Combat V3 definition ${id}`);
  return { ...row, id, artworkUrl, ability: { ...row.ability, id: `${id}:ability` } };
});

export const V3_1_ADJUSTMENTS = {
  shadowShakib: { energy: 5, attack: 5 },
  guardianTahsaan: { hp: 4, description: "Heal every other living ally here by 1. If no HP was restored, give Ward 1 to the oldest other living ally here." },
} as const;

export const V3_CHARACTERS: readonly V3CardDefinition[] = V3_BASELINE_CHARACTERS.map((row) => {
  if (row.id === "TE-044:shadow") return { ...row, ...V3_1_ADJUSTMENTS.shadowShakib };
  if (row.id === "TE-017:guardian") {
    const { hp, description } = V3_1_ADJUSTMENTS.guardianTahsaan;
    return { ...row, hp, ability: { ...row.ability, description } };
  }
  return { ...row };
});

const definitions = new Map(V3_CHARACTERS.map((definition) => [definition.id, definition]));

export function getV3CardDefinition(identityId: string, faction: Side): V3CardDefinition | undefined {
  return definitions.get(variantId(identityId, faction));
}

export function getFactionCardDefinition(identityId: string, faction: Side, rules?: "V3") {
  return rules === "V3" ? getV3CardDefinition(identityId, faction) : getCardDefinition(identityId);
}

const sharedStarter = [
  "TE-027", "TE-048", "TE-031", "TE-039", "TE-054", "TE-017",
  "TE-052", "TE-032", "TE-042", "TE-040", "TE-037",
] as const;

export const V3_STARTER_DECKS: Readonly<Record<Side, readonly string[]>> = {
  GUARDIAN: [...sharedStarter, "TE-001"],
  SHADOW: [...sharedStarter, "TE-002"],
};

export type V3DeckIssue =
  | { type: "DECK_SIZE"; count: number }
  | { type: "INVALID_IDENTITY"; index: number }
  | { type: "DUPLICATE_IDENTITY" | "UNKNOWN_IDENTITY" | "WRONG_FACTION"; identityId: string; index: number };

export type V3DeckValidation =
  | { ok: true; definitions: readonly V3CardDefinition[] }
  | { ok: false; issues: readonly V3DeckIssue[] };

/** Valid decks retain their identity order and resolve strictly within their faction. */
export function validateV3Deck(cards: readonly unknown[], faction: Side): V3DeckValidation {
  const issues: V3DeckIssue[] = [];
  const resolved: V3CardDefinition[] = [];
  const seen = new Set<string>();
  if (cards.length !== 12) issues.push({ type: "DECK_SIZE", count: cards.length });

  for (const [index, identityId] of cards.entries()) {
    if (typeof identityId !== "string") {
      issues.push({ type: "INVALID_IDENTITY", index });
      continue;
    }
    if (seen.has(identityId)) issues.push({ type: "DUPLICATE_IDENTITY", identityId, index });
    seen.add(identityId);
    const definition = getV3CardDefinition(identityId, faction);
    if (definition) {
      resolved.push(definition);
    } else {
      const type = identities.has(identityId) ? "WRONG_FACTION" : "UNKNOWN_IDENTITY";
      issues.push({ type, identityId, index });
    }
  }

  return issues.length ? { ok: false, issues } : { ok: true, definitions: resolved };
}

/** Named V2 decks can be selected for either side. Review both without rewriting a save. */
export function assessLegacyV3Deck(cards: readonly unknown[]): Readonly<Record<Side, V3DeckValidation>> {
  return {
    GUARDIAN: validateV3Deck(cards, "GUARDIAN"),
    SHADOW: validateV3Deck(cards, "SHADOW"),
  };
}
