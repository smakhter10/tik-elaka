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

export const PLAYBACK_SPEEDS = ["slow", "normal", "fast", "instant"] as const;
export type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number];
export const ENVIRONMENTAL_EFFECTS = ["off", "low", "high"] as const;
export type EnvironmentalEffects = (typeof ENVIRONMENTAL_EFFECTS)[number];
export type Language = "en" | "bn";

export interface AudioPreferences {
  master: number;
  music: number;
  effects: number;
  muted: boolean;
}

export const DEFAULT_AUDIO: AudioPreferences = { master: 70, music: 35, effects: 65, muted: false };

export function sanitizeAudio(raw: unknown): AudioPreferences {
  const data = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const percent = (key: "master" | "music" | "effects") => {
    const value = data[key];
    return typeof value === "number" && Number.isFinite(value)
      ? Math.min(100, Math.max(0, Math.round(value))) : DEFAULT_AUDIO[key];
  };
  return { master: percent("master"), music: percent("music"), effects: percent("effects"), muted: data.muted === true };
}

export interface Preferences {
  version: 1;
  language?: Language;
  faction: Side;
  timerEnabled: boolean;
  mirrorDeck: boolean;
  playbackSpeed: PlaybackSpeed;
  reducedMotion?: boolean;
  cinematicAbilities?: boolean;
  environmentalEffects?: EnvironmentalEffects;
  showCombatLog?: boolean;
  audio?: AudioPreferences;
}

export type Decks = Record<Side, string[]>;

export const DEFAULT_PREFERENCES: Preferences = {
  version: 1,
  faction: "GUARDIAN",
  timerEnabled: false,
  mirrorDeck: false,
  playbackSpeed: "normal",
};

export function defaultDecks(): Decks {
  return {
    GUARDIAN: [...STARTER_DECK],
    SHADOW: [...STARTER_DECK],
  };
}

export function safeStorage(): Storage | null {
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
  const audio = sanitizeAudio(record.audio);
  const customAudio = audio.muted || audio.master !== DEFAULT_AUDIO.master ||
    audio.music !== DEFAULT_AUDIO.music || audio.effects !== DEFAULT_AUDIO.effects;
  const environmentalEffects = ENVIRONMENTAL_EFFECTS.find((level) => level === record.environmentalEffects);
  return {
    version: 1,
    ...(record.language === "bn" ? { language: "bn" as const } : {}),
    ...(customAudio ? { audio } : {}),
    ...(record.reducedMotion === true ? { reducedMotion: true } : {}),
    ...(record.cinematicAbilities === false ? { cinematicAbilities: false } : {}),
    ...(environmentalEffects ? { environmentalEffects } : {}),
    ...(record.showCombatLog === false ? { showCombatLog: false } : {}),
    playbackSpeed: PLAYBACK_SPEEDS.find((speed) => speed === record.playbackSpeed) ?? "normal",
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
