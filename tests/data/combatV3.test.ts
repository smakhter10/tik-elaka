import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Side, V3AbilityTiming, V3CardDefinition } from "../../src/engine/types";
import { CHARACTER_ARTWORK } from "../../src/data/artwork";
import { CHARACTERS, getCardDefinition, STARTER_DECK } from "../../src/data/index";
import { isValidDeck } from "../../src/data/validate";
import {
  assessLegacyV3Deck,
  getV3CardDefinition,
  validateV3Deck,
  V3_BASELINE_CHARACTERS,
  V3_CHARACTERS,
  V3_IDENTITIES,
  V3_STARTER_DECKS,
} from "../../src/data/combatV3";

const sheet = readFileSync(new URL("../../docs/TIN_ELAKA_COMBAT_V3_1_CHARACTER_BALANCE.md", import.meta.url), "utf8");
const rows = sheet.split(/\r?\n/).map((line) => line.split("|").slice(1, -1).map((cell) => cell.trim()));
const sides = ["GUARDIAN", "SHADOW"] as const;

function timings(description: string): V3AbilityTiming[] {
  if (description.startsWith("Reaction: ")) return ["ON_DAMAGE_SURVIVED"];
  if (description.startsWith("End-turn: ")) return ["END_OF_TURN"];
  if (description.startsWith("Combat-start: ")) return ["COMBAT_START"];
  if (description.includes(" Combat-start: ")) return ["ON_DEPLOY", "COMBAT_START"];
  return ["ON_DEPLOY"];
}

function totals(definitions: readonly V3CardDefinition[]) {
  return {
    energy: definitions.reduce((sum, card) => sum + card.energy, 0),
    attack: definitions.reduce((sum, card) => sum + card.attack, 0),
    hp: definitions.reduce((sum, card) => sum + card.hp, 0),
  };
}

describe("Combat V3 catalog", () => {
  it("preserves all 36 identities and their names, lore and categories", () => {
    expect(V3_IDENTITIES).toHaveLength(36);
    expect(new Set(V3_IDENTITIES.map(({ id }) => id)).size).toBe(36);
    expect(V3_IDENTITIES.map(({ id, name, lore, category, inspiration }) => ({
      id, name, lore, category, inspiration,
    }))).toEqual(CHARACTERS.map(({ id, name, inspiration }) => {
      const [lore, category] = inspiration.split("; ");
      return { id, name, lore, category, inspiration };
    }));
  });

  it("matches every printed balance-sheet row, including mixed timing", () => {
    const cardRows = rows.filter((row) => row.length === 8 && /^TE-\d{3}$/.test(row[0]));
    expect(cardRows).toHaveLength(70);
    expect(V3_CHARACTERS).toHaveLength(70);
    expect(new Set(V3_CHARACTERS.map(({ id }) => id)).size).toBe(70);
    expect(new Set(V3_CHARACTERS.map(({ ability }) => ability.id)).size).toBe(70);

    const matched = new Set<string>();
    for (const [identityId, characterName, printedSide, energy, attack, hp, role, ability] of cardRows) {
      expect(["G", "S", "G only", "S only"]).toContain(printedSide);
      const faction: Side = printedSide.startsWith("G") ? "GUARDIAN" : "SHADOW";
      const definition = getV3CardDefinition(identityId, faction);
      const id = `${identityId}:${faction.toLowerCase()}`;
      const [, name, description] = /^\*\*(.+?):\*\* (.+)$/.exec(ability)!;
      expect(V3_IDENTITIES.find(({ id }) => id === identityId)?.name).toBe(characterName);
      expect(definition).toMatchObject({
        id, identityId, faction, energy: Number(energy), attack: Number(attack), hp: Number(hp), role,
        ability: { id: `${id}:ability`, name, description, timings: timings(description) },
      });
      matched.add(id);
    }
    expect(matched).toEqual(new Set(V3_CHARACTERS.map(({ id }) => id)));
    expect(getV3CardDefinition("TE-050", "SHADOW")?.ability.timings).toEqual(["ON_DEPLOY", "COMBAT_START"]);
  });

  it("has 34 paired identities, two exclusive leaders, and valid per-faction statistics", () => {
    const paired = V3_IDENTITIES.filter(({ id }) => sides.every((side) => getV3CardDefinition(id, side)));
    expect(paired).toHaveLength(34);
    expect(V3_IDENTITIES.filter((identity) => !paired.includes(identity)).map(({ id }) => id))
      .toEqual(["TE-001", "TE-002"]);
    expect(getV3CardDefinition("TE-001", "SHADOW")).toBeUndefined();
    expect(getV3CardDefinition("TE-002", "GUARDIAN")).toBeUndefined();
    expect(getV3CardDefinition("TE-999", "GUARDIAN")).toBeUndefined();
    for (const side of sides) {
      const definitions = V3_CHARACTERS.filter(({ faction }) => faction === side);
      expect(definitions).toHaveLength(35);
      expect(Array.from({ length: 6 }, (_, i) => definitions.filter(({ energy }) => energy === i + 1).length))
        .toEqual(side === "GUARDIAN" ? [2, 9, 14, 7, 1, 2] : [2, 9, 14, 7, 2, 1]);
      expect(totals(definitions)).toMatchObject(side === "GUARDIAN" ? { attack: 64, hp: 133 } : { attack: 81, hp: 116 });
      for (const { attack, energy, hp } of definitions) {
        expect([attack, energy, hp].every(Number.isInteger)).toBe(true);
        expect(energy).toBeGreaterThanOrEqual(1);
        expect(energy).toBeLessThanOrEqual(6);
        expect(attack).toBeGreaterThanOrEqual(0);
        expect(hp).toBeGreaterThan(0);
      }
    }
  });

  it("changes only the two retained variants and keeps their baseline recoverable", () => {
    const changed = V3_CHARACTERS.filter((card, index) => JSON.stringify(card) !== JSON.stringify(V3_BASELINE_CHARACTERS[index]));
    expect(changed.map(({ id }) => id).sort()).toEqual(["TE-017:guardian", "TE-044:shadow"]);
    expect(V3_BASELINE_CHARACTERS.find(({ id }) => id === "TE-017:guardian")?.hp).toBe(5);
    expect(V3_BASELINE_CHARACTERS.find(({ id }) => id === "TE-044:shadow")).toMatchObject({ energy: 6, attack: 6, hp: 5 });
  });

  it("keeps declared usage limits and separates metadata from V2 effect handlers", () => {
    expect(V3_CHARACTERS.flatMap(({ id, ability }) => ability.usageLimit ? [[id, ability.usageLimit]] : []))
      .toEqual([
        ["TE-042:guardian", { maxPerMatch: 1, countOn: "REACTION_QUEUED" }],
        ["TE-042:shadow", { maxPerMatch: 1, countOn: "REACTION_QUEUED" }],
        ["TE-047:guardian", { maxPerMatch: 2, countOn: "REINFORCEMENT_APPLIED" }],
        ["TE-047:shadow", { maxPerMatch: 2, countOn: "POSITIVE_HP_LOSS" }],
      ]);
    expect(V3_CHARACTERS.every(({ ability }) => !("effects" in ability))).toBe(true);
  });

  it("uses only the matching faction's original artwork file", () => {
    const urls = V3_CHARACTERS.map(({ identityId, faction, artworkUrl }) => {
      expect(artworkUrl).toBe(CHARACTER_ARTWORK[faction][identityId]);
      expect(artworkUrl).toContain(`/artworks/characters/${faction.toLowerCase()}/${identityId}_`);
      const path = artworkUrl.slice(artworkUrl.indexOf("/artworks/"));
      expect(existsSync(new URL(`../../public${path}`, import.meta.url))).toBe(true);
      return artworkUrl;
    });
    expect(new Set(urls).size).toBe(70);
    expect(V3_IDENTITIES.find(({ id }) => id === "TE-001")?.artwork.SHADOW).toBeNull();
    expect(V3_IDENTITIES.find(({ id }) => id === "TE-002")?.artwork.GUARDIAN).toBeNull();
  });
});

describe("Combat V3 deck compatibility", () => {
  it("resolves the exact recommended starter variant lists and curves", () => {
    const starters = rows.filter((row) => row.length === 4 && /^TE-\d{3}$/.test(row[1]));
    expect(starters).toHaveLength(12);
    for (const [index, side] of sides.entries()) {
      expect(V3_STARTER_DECKS[side]).toEqual(starters.map((row) => row[index + 1]));
      const result = validateV3Deck(V3_STARTER_DECKS[side], side);
      if (!result.ok) throw new Error(JSON.stringify(result.issues));
      expect(result.definitions.map(({ energy }) => energy)).toEqual(starters.map((row) => Number(row[3])));
      expect(result.definitions.every(({ faction }) => faction === side)).toBe(true);
      expect(totals(result.definitions)).toEqual(side === "GUARDIAN"
        ? { energy: 36, attack: 21, hp: 40 }
        : { energy: 36, attack: 31, hp: 35 });
    }
  });

  it("rejects duplicates, wrong deck size, wrong faction, variant IDs, and corrupt identity values", () => {
    const cards = V3_STARTER_DECKS.GUARDIAN;
    expect(validateV3Deck(cards.slice(0, 11), "GUARDIAN")).toEqual({
      ok: false, issues: [{ type: "DECK_SIZE", count: 11 }],
    });
    expect(validateV3Deck([...cards.slice(0, 8), cards[0], "TE-002", "TE-027:guardian", null], "GUARDIAN")).toEqual({
      ok: false, issues: [
        { type: "DUPLICATE_IDENTITY", identityId: "TE-027", index: 8 },
        { type: "WRONG_FACTION", identityId: "TE-002", index: 9 },
        { type: "UNKNOWN_IDENTITY", identityId: "TE-027:guardian", index: 10 },
        { type: "INVALID_IDENTITY", index: 11 },
      ],
    });
    expect(validateV3Deck(cards, "SHADOW")).toEqual({
      ok: false, issues: [{ type: "WRONG_FACTION", identityId: "TE-001", index: 11 }],
    });
  });

  it("assesses a legacy saved list per faction without rewriting it or changing live V2", () => {
    const saved = Object.freeze([...STARTER_DECK]);
    expect(isValidDeck(saved)).toBe(true);
    expect(getCardDefinition("TE-001")).toMatchObject({ energy: 5, attack: 3, hp: 7 });
    const compatibility = assessLegacyV3Deck(saved);
    const guardian = compatibility.GUARDIAN;
    if (!guardian.ok) throw new Error(JSON.stringify(guardian.issues));
    expect(guardian.definitions.map(({ identityId }) => identityId)).toEqual(saved);
    expect(compatibility.SHADOW).toMatchObject({
      ok: false, issues: [{ type: "WRONG_FACTION", identityId: "TE-001", index: saved.indexOf("TE-001") }],
    });
    expect(saved).toEqual(STARTER_DECK);

    const shared = V3_IDENTITIES.filter(({ id }) => sides.every((side) => getV3CardDefinition(id, side)))
      .slice(0, 12).map(({ id }) => id);
    expect(assessLegacyV3Deck(shared)).toMatchObject({ GUARDIAN: { ok: true }, SHADOW: { ok: true } });
  });
});
