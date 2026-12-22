import charactersRaw from "./characters.json";
import locationsRaw from "./locations.json";
import starterDecksRaw from "./starterDecks.json";
import type {
  CardDefinition,
  LocationDefinition,
  StarterDeckDefinition,
} from "../engine/types";

export const CONTENT_VERSION = "1.0.0";
export const RULE_VERSION = "1.0.0";

export const CHARACTERS = charactersRaw as unknown as CardDefinition[];
export const LOCATIONS = locationsRaw as unknown as LocationDefinition[];
export const STARTER_DECKS = starterDecksRaw as unknown as StarterDeckDefinition[];

export const CHARACTER_BY_ID: Record<string, CardDefinition> = Object.fromEntries(
  CHARACTERS.map((c) => [c.id, c]),
);
export const LOCATION_BY_ID: Record<string, LocationDefinition> = Object.fromEntries(
  LOCATIONS.map((l) => [l.id, l]),
);

export const ALL_CHARACTER_IDS: string[] = CHARACTERS.map((c) => c.id);
export const ALL_LOCATION_IDS: string[] = LOCATIONS.map((l) => l.id);
export const STARTER_DECK: string[] = STARTER_DECKS[0]?.cards ?? [];

export function getCardDefinition(id: string): CardDefinition | undefined {
  return CHARACTER_BY_ID[id];
}

export function getLocationDefinition(id: string): LocationDefinition | undefined {
  return LOCATION_BY_ID[id];
}
