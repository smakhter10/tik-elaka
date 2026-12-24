export type Faction = "GUARDIAN" | "SHADOW";

export interface CharacterCardData {
  /** Stable definition ID, e.g. "TE-001". */
  id: string;
  name: string;
  faction: Faction;
  artworkUrl: string;
  energy: number;
  /** Current Attack (Combat V2; v1 field name was "power"). */
  attack: number;
  /** Current HP. */
  hp: number;
  /** Maximum HP. */
  maxHp: number;
  lore?: string;
  role?: string;
  timings?: string;
  rules?: "V3";
  abilityName: string;
  abilityDescription: string;
}

export interface LocationCardData {
  /** Stable definition ID, e.g. "TE-L01". */
  id: string;
  name: string;
  artworkUrl: string;
  abilityName: string;
  abilityDescription: string;
}

export const FACTION_LABEL: Record<Faction, string> = {
  GUARDIAN: "Guardian",
  SHADOW: "Shadow",
};

/** Resolve a file below `public/artworks/` while respecting Vite's base URL. */
export function artworkUrl(relativePath: string): string {
  const base = import.meta.env.BASE_URL || "/";
  return `${base.replace(/\/+$/, "")}/artworks/${relativePath.replace(/^\/+/, "")}`;
}

export const CARD_BACK_ARTWORK: Record<Faction, string> = {
  GUARDIAN: artworkUrl("card-backs/guardian-card-back.webp"),
  SHADOW: artworkUrl("card-backs/shadow-card-back.webp"),
};
