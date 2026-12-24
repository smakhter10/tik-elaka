import { artworkUrl, type CharacterCardData, type LocationCardData } from "./types";

export interface ShowcaseCharacter extends CharacterCardData {
  /** Unique demo key — the two Tahsaan variants share the TE-017 card ID. */
  uid: string;
  /** Optional caption shown only in the showcase controls. */
  variantLabel?: string;
}

/** Test roster for the Card Showcase page (values supplied by the brief). */
export const SHOWCASE_CHARACTERS: ShowcaseCharacter[] = [
  {
    uid: "bonbibi",
    id: "TE-001",
    name: "Bonbibi",
    faction: "GUARDIAN",
    artworkUrl: artworkUrl("characters/guardian/TE-001_bonbibi.webp"),
    energy: 5,
    attack: 4,
    hp: 8,
    maxHp: 8,
    abilityName: "Forest's Blessing",
    abilityDescription: "On entry, heal every other ally here by 2 HP.",
  },
  {
    uid: "chhayaraj",
    id: "TE-002",
    name: "Chhayaraj",
    faction: "SHADOW",
    artworkUrl: artworkUrl("characters/shadow/TE-002_chhayaraj.webp"),
    energy: 6,
    attack: 6,
    hp: 7,
    maxHp: 7,
    abilityName: "Reflection Curse",
    abilityDescription:
      "On entry, set your Attack to the strongest enemy's current Attack here if it exceeds your own, up to a maximum of 12.",
  },
  {
    uid: "tahsaan-guardian",
    id: "TE-017",
    name: "Tahsaan",
    faction: "GUARDIAN",
    artworkUrl: artworkUrl("characters/guardian/TE-017_tahsaan.webp"),
    energy: 3,
    attack: 3,
    hp: 5,
    maxHp: 5,
    abilityName: "Celestial Chorus",
    abilityDescription: "On entry, give all other allies here +1 Attack.",
    variantLabel: "Guardian",
  },
  {
    uid: "tahsaan-shadow",
    id: "TE-017",
    name: "Tahsaan",
    faction: "SHADOW",
    artworkUrl: artworkUrl("characters/shadow/TE-017_tahsaan_shadow.webp"),
    energy: 3,
    attack: 3,
    hp: 5,
    maxHp: 5,
    abilityName: "Celestial Chorus",
    abilityDescription: "On entry, give all other allies here +1 Attack.",
    variantLabel: "Shadow",
  },
  {
    uid: "raba-jhakanaka",
    id: "TE-033",
    name: "Raba Jhakanaka",
    faction: "GUARDIAN",
    artworkUrl: artworkUrl("characters/guardian/TE-033_raba-jhakanaka.webp"),
    energy: 2,
    attack: 3,
    hp: 3,
    maxHp: 3,
    abilityName: "Punchline",
    abilityDescription:
      "On entry, give the weakest other ally here +2 Attack if an enemy is present.",
  },
];

/** Test locations for the Card Showcase page. */
export const SHOWCASE_LOCATIONS: LocationCardData[] = [
  {
    id: "TE-L01",
    name: "Bonchhaya",
    artworkUrl: artworkUrl("locations/TE-L01_bonchhaya.webp"),
    abilityName: "Forest Sanctuary",
    abilityDescription:
      "At the end of each turn, each side heals its most injured surviving Echo here by 1 HP.",
  },
  {
    id: "TE-L02",
    name: "Shonar Teer",
    artworkUrl: artworkUrl("locations/TE-L02_shonar-teer.webp"),
    abilityName: "Open Horizon",
    abilityDescription:
      "At final scoring, each side with at least one Echo here gives its oldest Echo +1 maximum and current HP per empty friendly slot here (maximum +3).",
  },
];

/** Extra prose used only by the showcase "long-text stress test" toggle. */
export const LOCATION_STRESS_SUFFIX: Record<string, string> = {
  "TE-L01":
    "If several Echoes are tied for most injured, each of them heals instead.",
  "TE-L02":
    "Empty slots are counted after all movement effects have been resolved.",
};
