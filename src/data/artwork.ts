/**
 * Deterministic mapping from gameplay definition IDs to original WebP/PNG
 * artwork copied byte-identically into public/artworks/.
 * Generated from the file names in public/artworks/.
 */
import type { Side } from "../engine/types";

/** Resolve a file below `public/artworks/` while respecting Vite's base URL. */
export function artworkUrl(relativePath: string): string {
  const base = import.meta.env?.BASE_URL || "/";
  return `${base.replace(/\/+$/, "")}/artworks/${relativePath.replace(/^\/+/, "")}`;
}

export const CHARACTER_ARTWORK: Record<Side, Record<string, string>> = {
  GUARDIAN: {
  "TE-001": artworkUrl("characters/guardian/TE-001_bonbibi.webp"),
  "TE-004": artworkUrl("characters/guardian/TE-004_pritila.webp"),
  "TE-005": artworkUrl("characters/guardian/TE-005_rokeya-noor.webp"),
  "TE-006": artworkUrl("characters/guardian/TE-006_nazrul-agni.webp"),
  "TE-009": artworkUrl("characters/guardian/TE-009_lalon-fakir.webp"),
  "TE-017": artworkUrl("characters/guardian/TE-017_tahsaan.webp"),
  "TE-018": artworkUrl("characters/guardian/TE-018_shakiraan.webp"),
  "TE-020": artworkUrl("characters/guardian/TE-020_tamiraan.webp"),
  "TE-021": artworkUrl("characters/guardian/TE-021_sabina-shikha.webp"),
  "TE-022": artworkUrl("characters/guardian/TE-022_chanchal-rupa.webp"),
  "TE-024": artworkUrl("characters/guardian/TE-024_moshar-rosh.webp"),
  "TE-027": artworkUrl("characters/guardian/TE-027_ayman-shikkha.webp"),
  "TE-028": artworkUrl("characters/guardian/TE-028_muneira.webp"),
  "TE-029": artworkUrl("characters/guardian/TE-029_nadir-pathik.webp"),
  "TE-031": artworkUrl("characters/guardian/TE-031_rafsaan-bhoj.webp"),
  "TE-032": artworkUrl("characters/guardian/TE-032_prottoy-natok.webp"),
  "TE-033": artworkUrl("characters/guardian/TE-033_raba-jhakanaka.webp"),
  "TE-037": artworkUrl("characters/guardian/TE-037_hamza-dhrubo.webp"),
  "TE-038": artworkUrl("characters/guardian/TE-038_jamal-joddha.webp"),
  "TE-039": artworkUrl("characters/guardian/TE-039_rakib-bijoy.webp"),
  "TE-040": artworkUrl("characters/guardian/TE-040_taskin-tufaan.webp"),
  "TE-041": artworkUrl("characters/guardian/TE-041_fizaan.webp"),
  "TE-042": artworkUrl("characters/guardian/TE-042_nishor.webp"),
  "TE-043": artworkUrl("characters/guardian/TE-043_apurvayan.webp"),
  "TE-044": artworkUrl("characters/guardian/TE-044_shakib-sheraan.webp"),
  "TE-045": artworkUrl("characters/guardian/TE-045_mehza-noor.webp"),
  "TE-046": artworkUrl("characters/guardian/TE-046_farin-tara.webp"),
  "TE-047": artworkUrl("characters/guardian/TE-047_tisha-jhinuk.webp"),
  "TE-048": artworkUrl("characters/guardian/TE-048_polash-rong.webp"),
  "TE-049": artworkUrl("characters/guardian/TE-049_yunus-shunno.webp"),
  "TE-050": artworkUrl("characters/guardian/TE-050_nahid-shikha.webp"),
  "TE-051": artworkUrl("characters/guardian/TE-051_partho-bakya.webp"),
  "TE-052": artworkUrl("characters/guardian/TE-052_pritom-shoor.webp"),
  "TE-053": artworkUrl("characters/guardian/TE-053_xefera.webp"),
  "TE-054": artworkUrl("characters/guardian/TE-054_ridy-nritya.webp"),
  },
  SHADOW: {
  "TE-002": artworkUrl("characters/shadow/TE-002_chhayaraj.webp"),
  "TE-004": artworkUrl("characters/shadow/TE-004_pritila_shadow.webp"),
  "TE-005": artworkUrl("characters/shadow/TE-005_rokeya-noor_shadow.webp"),
  "TE-006": artworkUrl("characters/shadow/TE-006_nazrul-agni_shadow.png"),
  "TE-009": artworkUrl("characters/shadow/TE-009_lalon-fakir_shadow.webp"),
  "TE-017": artworkUrl("characters/shadow/TE-017_tahsaan_shadow.webp"),
  "TE-018": artworkUrl("characters/shadow/TE-018_shakiraan_shadow.webp"),
  "TE-020": artworkUrl("characters/shadow/TE-020_tamiraan_shadow.webp"),
  "TE-021": artworkUrl("characters/shadow/TE-021_sabina-shikha_shadow.webp"),
  "TE-022": artworkUrl("characters/shadow/TE-022_chanchal-rupa_shadow.webp"),
  "TE-024": artworkUrl("characters/shadow/TE-024_moshar-rosh_shadow.webp"),
  "TE-027": artworkUrl("characters/shadow/TE-027_ayman-shikkha_shadow.webp"),
  "TE-028": artworkUrl("characters/shadow/TE-028_muneira_shadow.webp"),
  "TE-029": artworkUrl("characters/shadow/TE-029_nadir-pathik_shadow.webp"),
  "TE-031": artworkUrl("characters/shadow/TE-031_rafsaan-bhoj_shadow.webp"),
  "TE-032": artworkUrl("characters/shadow/TE-032_prottoy-natok_shadow.webp"),
  "TE-033": artworkUrl("characters/shadow/TE-033_raba-jhakanaka_shadow.webp"),
  "TE-037": artworkUrl("characters/shadow/TE-037_hamza-dhrubo_shadow.png"),
  "TE-038": artworkUrl("characters/shadow/TE-038_jamal-joddha_shadow.webp"),
  "TE-039": artworkUrl("characters/shadow/TE-039_rakib-bijoy_shadow.webp"),
  "TE-040": artworkUrl("characters/shadow/TE-040_taskin-tufaan_shadow.webp"),
  "TE-041": artworkUrl("characters/shadow/TE-041_fizaan_shadow.webp"),
  "TE-042": artworkUrl("characters/shadow/TE-042_nishor_shadow.webp"),
  "TE-043": artworkUrl("characters/shadow/TE-043_apurvayan_shadow.webp"),
  "TE-044": artworkUrl("characters/shadow/TE-044_shakib-sheraan_shadow.webp"),
  "TE-045": artworkUrl("characters/shadow/TE-045_mehza-noor_shadow.webp"),
  "TE-046": artworkUrl("characters/shadow/TE-046_farin-tara_shadow.webp"),
  "TE-047": artworkUrl("characters/shadow/TE-047_tisha-jhinuk_shadow.webp"),
  "TE-048": artworkUrl("characters/shadow/TE-048_polash-rong_shadow.webp"),
  "TE-049": artworkUrl("characters/shadow/TE-049_yunus-shunno_shadow.webp"),
  "TE-050": artworkUrl("characters/shadow/TE-050_nahid-shikha_shadow.webp"),
  "TE-051": artworkUrl("characters/shadow/TE-051_partho-bakya_shadow.webp"),
  "TE-052": artworkUrl("characters/shadow/TE-052_pritom-shoor_shadow.webp"),
  "TE-053": artworkUrl("characters/shadow/TE-053_xefera_shadow.webp"),
  "TE-054": artworkUrl("characters/shadow/TE-054_ridy-nritya_shadow.webp"),
  },
};

export const LOCATION_ARTWORK: Record<string, string> = {
  "TE-L01": artworkUrl("locations/TE-L01_bonchhaya.webp"),
  "TE-L02": artworkUrl("locations/TE-L02_shonar-teer.webp"),
  "TE-L03": artworkUrl("locations/TE-L03_padmar-dwar.webp"),
  "TE-L04": artworkUrl("locations/TE-L04_nagar-rekha.webp"),
  "TE-L05": artworkUrl("locations/TE-L05_jadubazar.webp"),
  "TE-L06": artworkUrl("locations/TE-L06_bijoy-arena.webp"),
  "TE-L07": artworkUrl("locations/TE-L07_golap-durbar.webp"),
  "TE-L08": artworkUrl("locations/TE-L08_lal-durg.webp"),
  "TE-L09": artworkUrl("locations/TE-L09_bhashar-alok.webp"),
  "TE-L10": artworkUrl("locations/TE-L10_nouka-ghat.webp"),
  "TE-L11": artworkUrl("locations/TE-L11_nilmoti-dweep.webp"),
  "TE-L12": artworkUrl("locations/TE-L12_neel-hrod.webp"),
  "TE-L13": artworkUrl("locations/TE-L13_shobuj-bagan.webp"),
  "TE-L14": artworkUrl("locations/TE-L14_jolbon.webp"),
  "TE-L15": artworkUrl("locations/TE-L15_meghshikhor.webp"),
  "TE-L16": artworkUrl("locations/TE-L16_dui-surjo.webp"),
  "TE-L17": artworkUrl("locations/TE-L17_shila-bihar.webp"),
  "TE-L18": artworkUrl("locations/TE-L18_shomudro-bandar.webp"),
};

export const BATTLEFIELD_ARTWORK = {
  desktop: artworkUrl("battlefields/between-the-realms-desktop.webp"),
  mobile: artworkUrl("battlefields/between-the-realms-mobile.webp"),
} as const;

/**
 * Artwork for a character played by a given faction. Both factions share all
 * 36 Echo identities, but two originals only exist for one faction
 * (TE-002 Chhayaraj is Shadow-only, TE-001 Bonbibi is Guardian-only).
 * Those fall back to the other faction's original artwork while the card
 * frame, badge tint and UI keep the playing faction's identity.
 */
export function characterArtworkUrl(definitionId: string, faction: Side): string | null {
  const own = CHARACTER_ARTWORK[faction][definitionId];
  if (own) return own;
  const other: Side = faction === "GUARDIAN" ? "SHADOW" : "GUARDIAN";
  return CHARACTER_ARTWORK[other][definitionId] ?? null;
}

export function locationArtworkUrl(definitionId: string): string | null {
  return LOCATION_ARTWORK[definitionId] ?? null;
}
