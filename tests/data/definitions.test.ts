import { describe, expect, it } from "vitest";
import {
  ALL_CHARACTER_IDS,
  ALL_LOCATION_IDS,
  CHARACTERS,
  LOCATIONS,
  STARTER_DECK,
} from "../../src/data/index";
import { isValidDeck, validateAllDefinitions } from "../../src/data/validate";

describe("content definitions", () => {
  it("validates all character, location and starter-deck definitions", () => {
    const report = validateAllDefinitions();
    expect(report.errors).toEqual([]);
    expect(report.ok).toBe(true);
  });

  it("has 36 unique character IDs and 18 unique location IDs", () => {
    expect(CHARACTERS).toHaveLength(36);
    expect(LOCATIONS).toHaveLength(18);
    expect(new Set(ALL_CHARACTER_IDS).size).toBe(36);
    expect(new Set(ALL_LOCATION_IDS).size).toBe(18);
  });

  it("has the approved starter deck of 12 unique valid cards", () => {
    expect(STARTER_DECK).toHaveLength(12);
    expect(new Set(STARTER_DECK).size).toBe(12);
    expect(isValidDeck(STARTER_DECK)).toBe(true);
  });

  it("rejects invalid decks (duplicates, wrong size, unknown ids)", () => {
    expect(isValidDeck([...STARTER_DECK.slice(0, 11), STARTER_DECK[0] as string])).toBe(false);
    expect(isValidDeck(STARTER_DECK.slice(0, 11))).toBe(false);
    expect(isValidDeck([...STARTER_DECK.slice(0, 11), "TE-999"])).toBe(false);
  });

  it("keeps prototype assets null for every character and location", () => {
    for (const c of CHARACTERS) {
      expect(c.assets.guardian).toBeNull();
      expect(c.assets.shadow).toBeNull();
    }
    for (const l of LOCATIONS) {
      expect(l.assets.guardian).toBeNull();
      expect(l.assets.shadow).toBeNull();
    }
  });

  it("uses integer stats for every character", () => {
    for (const c of CHARACTERS) {
      expect(Number.isInteger(c.energy)).toBe(true);
      expect(Number.isInteger(c.attack)).toBe(true);
      expect(Number.isInteger(c.hp)).toBe(true);
    }
  });
});
