import { describe, expect, it } from "vitest";
import { V3_CHARACTERS } from "../../src/data/combatV3";
import { LOCATIONS } from "../../src/data/index";
import { translate } from "../../src/i18n/text";
import { sanitizePreferences } from "../../src/services/preferences";
import { LOCATION_SUMMARIES } from "../../src/components/battlefield/locationCopy";

describe("Bangla locale", () => {
  it("keeps English as the default and only persists a supported override", () => {
    expect(sanitizePreferences({ version: 1 }).language).toBeUndefined();
    expect(sanitizePreferences({ language: "other" }).language).toBeUndefined();
    expect(sanitizePreferences({ language: "bn", faction: "SHADOW" })).toMatchObject({
      language: "bn", faction: "SHADOW",
    });
  });

  it("translates the live faction abilities and location rules", () => {
    for (const { ability } of V3_CHARACTERS) {
      expect(translate("bn", ability.name)).toMatch(/[\u0980-\u09ff]/);
      expect(translate("bn", ability.description)).toMatch(/[\u0980-\u09ff]/);
    }
    for (const location of LOCATIONS) {
      expect(translate("bn", location.description)).toMatch(/[\u0980-\u09ff]/);
      expect(translate("bn", LOCATION_SUMMARIES[location.id])).toMatch(/[\u0980-\u09ff]/);
    }
  });

  it("formats translated messages and falls back to the original copy when necessary", () => {
    const source = "Choose a location for {name}.";
    expect(translate("en", source, { name: "Bonbibi" })).toBe("Choose a location for Bonbibi.");
    expect(translate("bn", source, { name: "বনবিবি" })).toBe("বনবিবি-এর জন্য একটি লোকেশন বাছুন।");
    expect(translate("bn", "untranslated text")).toBe("untranslated text");
  });
});
