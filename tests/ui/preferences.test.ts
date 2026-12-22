// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  DECKS_KEY,
  DEFAULT_PREFERENCES,
  PREFS_KEY,
  defaultDecks,
  loadDecks,
  loadPreferences,
  sanitizeDecks,
  sanitizePreferences,
  saveDeck,
  savePreferences,
} from "../../src/services/preferences";
import { ALL_CHARACTER_IDS, STARTER_DECK } from "../../src/data/index";

const OTHER_DECK = ALL_CHARACTER_IDS.filter((id) => !STARTER_DECK.includes(id)).slice(0, 12);

beforeEach(() => {
  window.localStorage.clear();
});

describe("versioned local preferences", () => {
  it("falls back to defaults when storage is empty", () => {
    expect(loadPreferences()).toEqual(DEFAULT_PREFERENCES);
    expect(loadDecks()).toEqual(defaultDecks());
    expect(loadDecks().GUARDIAN).toEqual(STARTER_DECK);
    expect(loadDecks().SHADOW).toEqual(STARTER_DECK);
  });

  it("round-trips valid preferences under a versioned key", () => {
    savePreferences({ version: 1, faction: "SHADOW", timerEnabled: true, mirrorDeck: true });
    const raw = window.localStorage.getItem(PREFS_KEY);
    expect(raw).not.toBeNull();
    expect(JSON.parse(raw as string)).toEqual({
      version: 1,
      faction: "SHADOW",
      timerEnabled: true,
      mirrorDeck: true,
    });
    expect(loadPreferences()).toEqual({
      version: 1,
      faction: "SHADOW",
      timerEnabled: true,
      mirrorDeck: true,
    });
  });

  it("sanitizes invalid or corrupted preferences back to safe defaults", () => {
    window.localStorage.setItem(PREFS_KEY, "{not json");
    expect(loadPreferences()).toEqual(DEFAULT_PREFERENCES);

    window.localStorage.setItem(
      PREFS_KEY,
      JSON.stringify({ faction: "PIRATE", timerEnabled: "yes", mirrorDeck: 1, version: 99 }),
    );
    expect(loadPreferences()).toEqual(DEFAULT_PREFERENCES);

    expect(sanitizePreferences(null)).toEqual(DEFAULT_PREFERENCES);
    expect(sanitizePreferences({ faction: "SHADOW", timerEnabled: true })).toEqual({
      version: 1,
      faction: "SHADOW",
      timerEnabled: true,
      mirrorDeck: false,
    });
  });

  it("persists a valid 12-card deck per faction", () => {
    saveDeck("GUARDIAN", OTHER_DECK);
    expect(loadDecks().GUARDIAN).toEqual(OTHER_DECK);
    expect(loadDecks().SHADOW).toEqual(STARTER_DECK);

    saveDeck("SHADOW", OTHER_DECK);
    expect(loadDecks().SHADOW).toEqual(OTHER_DECK);
    const raw = window.localStorage.getItem(DECKS_KEY);
    expect(JSON.parse(raw as string)).toEqual({ GUARDIAN: OTHER_DECK, SHADOW: OTHER_DECK });
  });

  it("refuses to persist invalid decks", () => {
    saveDeck("GUARDIAN", OTHER_DECK);
    saveDeck("GUARDIAN", OTHER_DECK.slice(0, 11));
    saveDeck("GUARDIAN", [...OTHER_DECK.slice(0, 11), OTHER_DECK[0] as string]);
    saveDeck("GUARDIAN", [...OTHER_DECK.slice(0, 11), "TE-999"]);
    saveDeck("GUARDIAN", []);
    expect(loadDecks().GUARDIAN).toEqual(OTHER_DECK);
  });

  it("sanitizes stored decks independently per faction", () => {
    const sanitized = sanitizeDecks({
      GUARDIAN: OTHER_DECK,
      SHADOW: ["TE-001", "TE-001"],
    });
    expect(sanitized.GUARDIAN).toEqual(OTHER_DECK);
    expect(sanitized.SHADOW).toEqual(STARTER_DECK);

    const unknown = sanitizeDecks({
      GUARDIAN: [...OTHER_DECK.slice(0, 11), "TE-999"],
      SHADOW: [...OTHER_DECK, "TE-001"],
    });
    expect(unknown).toEqual(defaultDecks());

    const nonString = sanitizeDecks({ GUARDIAN: OTHER_DECK.map((id, i) => (i === 0 ? 1 : id)) });
    expect(nonString.GUARDIAN).toEqual(STARTER_DECK);

    expect(sanitizeDecks("garbage")).toEqual(defaultDecks());
    expect(sanitizeDecks(null)).toEqual(defaultDecks());
  });

  it("falls back to starter decks when stored JSON is corrupted", () => {
    window.localStorage.setItem(DECKS_KEY, "[[[");
    expect(loadDecks()).toEqual(defaultDecks());
    window.localStorage.setItem(DECKS_KEY, JSON.stringify({ GUARDIAN: OTHER_DECK }));
    const loaded = loadDecks();
    expect(loaded.GUARDIAN).toEqual(OTHER_DECK);
    expect(loaded.SHADOW).toEqual(STARTER_DECK);
  });
});
