import type { Side } from "../engine/types";
import { STARTER_DECK } from "../data/index";
import { isValidDeck } from "../data/validate";

/**
 * Versioned browser-local preferences.
 * Only validated settings and deck IDs are stored; never match state or secrets.
 * Any missing, corrupt or invalid data falls back to safe defaults.
 */

export const PREFS_KEY = "tin-elaka.prefs.v1";
export const DECKS_KEY = "tin-elaka.decks.v1";

export interface Preferences {
  version: 1;
  faction: Side;
  timerEnabled: boolean;
  mirrorDeck: boolean;
}

export type Decks = Record<Side, string[]>;

export const DEFAULT_PREFERENCES: Preferences = {
  version: 1,
  faction: "GUARDIAN",
  timerEnabled: false,
  mirrorDeck: false,
};

export function defaultDecks(): Decks {
  return {
    GUARDIAN: [...STARTER_DECK],
    SHADOW: [...STARTER_DECK],
  };
}

function safeStorage(): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    const storage = window.localStorage;
    if (!storage) return null;
    // Probe access (can throw in private-mode or sandboxed contexts).
    const probe = "__tin_elaka_probe__";
    storage.setItem(probe, "1");
    storage.removeItem(probe);
    return storage;
  } catch {
    return null;
  }
}

function isSide(value: unknown): value is Side {
  return value === "GUARDIAN" || value === "SHADOW";
}

export function sanitizePreferences(raw: unknown): Preferences {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_PREFERENCES };
  const record = raw as Record<string, unknown>;
  return {
    version: 1,
    faction: isSide(record.faction) ? record.faction : DEFAULT_PREFERENCES.faction,
    timerEnabled:
      typeof record.timerEnabled === "boolean"
        ? record.timerEnabled
        : DEFAULT_PREFERENCES.timerEnabled,
    mirrorDeck:
      typeof record.mirrorDeck === "boolean"
        ? record.mirrorDeck
        : DEFAULT_PREFERENCES.mirrorDeck,
  };
}

export function sanitizeDecks(raw: unknown): Decks {
  const fallback = defaultDecks();
  if (!raw || typeof raw !== "object") return fallback;
  const record = raw as Record<string, unknown>;
  const pick = (side: Side): string[] => {
    const candidate = record[side];
    return Array.isArray(candidate) &&
      candidate.every((id): id is string => typeof id === "string") &&
      isValidDeck(candidate)
      ? [...candidate]
      : [...fallback[side]];
  };
  return { GUARDIAN: pick("GUARDIAN"), SHADOW: pick("SHADOW") };
}

export function loadPreferences(): Preferences {
  const storage = safeStorage();
  if (!storage) return { ...DEFAULT_PREFERENCES };
  try {
    const text = storage.getItem(PREFS_KEY);
    if (!text) return { ...DEFAULT_PREFERENCES };
    return sanitizePreferences(JSON.parse(text));
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function savePreferences(prefs: Preferences): void {
  const storage = safeStorage();
  if (!storage) return;
  try {
    storage.setItem(PREFS_KEY, JSON.stringify(sanitizePreferences(prefs)));
  } catch {
    // Storage unavailable/full: preferences stay in memory only.
  }
}

export function loadDecks(): Decks {
  const storage = safeStorage();
  if (!storage) return defaultDecks();
  try {
    const text = storage.getItem(DECKS_KEY);
    if (!text) return defaultDecks();
    return sanitizeDecks(JSON.parse(text));
  } catch {
    return defaultDecks();
  }
}

/** Persist a deck only when it is a valid 12-card deck. */
export function saveDeck(side: Side, cards: readonly string[]): void {
  if (!isValidDeck(cards)) return;
  const storage = safeStorage();
  if (!storage) return;
  try {
    const current = loadDecks();
    current[side] = [...cards];
    storage.setItem(DECKS_KEY, JSON.stringify(current));
  } catch {
    // Ignore storage failures.
  }
}
