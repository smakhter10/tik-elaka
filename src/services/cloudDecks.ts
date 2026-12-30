/**
 * Pure helpers for local deck import and account-scoped import prompts.
 * No network or Supabase code; cloud I/O lives in accountBackend.ts.
 */
import { validateV3Deck } from "../data/combatV3";
import type { Side } from "../engine/types";
import { safeStorage } from "./preferences";

export const IMPORT_CHOICE_KEY = "tin-elaka.account-import-choice.v1";

export interface LocalDeckLike {
  id: string;
  name: string;
  cards: readonly string[];
}

export interface ImportableLocalDeck extends LocalDeckLike {
  faction: Side;
  cards: string[];
}

/**
 * Infers which faction a locally saved deck is legal for under Combat V3.
 * A deck legal for both factions prefers the side it is selected for.
 * Returns null when the deck is not legal for either faction (it stays local only).
 */
export function inferDeckFaction(cards: readonly string[], preferredSide?: Side): Side | null {
  const guardianOk = validateV3Deck(cards, "GUARDIAN").ok;
  const shadowOk = validateV3Deck(cards, "SHADOW").ok;
  if (guardianOk && shadowOk) return preferredSide ?? "GUARDIAN";
  if (guardianOk) return "GUARDIAN";
  if (shadowOk) return "SHADOW";
  return null;
}

export function selectedSideForDeck(
  deckId: string,
  selected: Partial<Record<Side, string>> | null | undefined,
): Side | undefined {
  if (selected?.GUARDIAN === deckId) return "GUARDIAN";
  if (selected?.SHADOW === deckId) return "SHADOW";
  return undefined;
}

/** Local decks not yet represented in the account (by stable source_local_id). */
export function importableLocalDecks(
  localDecks: readonly LocalDeckLike[],
  selected: Partial<Record<Side, string>> | null | undefined,
  cloudDecks: readonly { sourceLocalId?: string | null }[],
): ImportableLocalDeck[] {
  const imported = new Set(
    cloudDecks
      .map((deck) => deck.sourceLocalId)
      .filter((id): id is string => typeof id === "string" && id.length > 0),
  );
  const result: ImportableLocalDeck[] = [];
  for (const deck of localDecks) {
    if (imported.has(deck.id)) continue;
    const faction = inferDeckFaction(
      deck.cards,
      selectedSideForDeck(deck.id, selected),
    );
    if (!faction) continue;
    result.push({ id: deck.id, name: deck.name, cards: [...deck.cards], faction });
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* Import runner (backend confirmation required per deck)              */
/* ------------------------------------------------------------------ */

export type ImportOutcomeStatus = "importing" | "imported" | "exists" | "failed";

export interface LocalDeckImportCreateInput {
  id: string;
  name: string;
  faction: Side;
  cardIds: string[];
  sourceLocalId: string;
}

export interface LocalDeckImportCreateResult {
  status: string;
  deck: unknown;
  error?: { message?: string } | null;
}

export interface LocalDeckImportOutcome {
  deck: ImportableLocalDeck;
  status: "imported" | "exists" | "failed";
  error?: string;
}

/**
 * Copies local decks to the account one at a time. Local copies are never
 * touched, and a deck only counts as imported once the server returns a
 * confirmed row for CREATED or an idempotent EXISTS (same source_local_id).
 */
export async function importLocalDecks(
  decks: readonly ImportableLocalDeck[],
  createDeck: (input: LocalDeckImportCreateInput) => Promise<LocalDeckImportCreateResult>,
  options: {
    newId?: () => string;
    onProgress?: (deckId: string, status: ImportOutcomeStatus, error?: string) => void;
  } = {},
): Promise<LocalDeckImportOutcome[]> {
  const newId = options.newId ?? newEntityId;
  const outcomes: LocalDeckImportOutcome[] = [];
  for (const deck of decks) {
    options.onProgress?.(deck.id, "importing");
    let outcome: LocalDeckImportOutcome;
    try {
      const result = await createDeck({
        id: newId(),
        name: deck.name,
        faction: deck.faction,
        cardIds: [...deck.cards],
        sourceLocalId: deck.id,
      });
      if (result.deck && (result.status === "CREATED" || result.status === "EXISTS")) {
        outcome = { deck, status: result.status === "EXISTS" ? "exists" : "imported" };
      } else {
        outcome = {
          deck,
          status: "failed",
          error: result.error?.message ?? "The server did not confirm this import. Your local deck is unchanged.",
        };
      }
    } catch {
      outcome = {
        deck,
        status: "failed",
        error: "Could not reach the cloud. Your local deck is unchanged.",
      };
    }
    outcomes.push(outcome);
    options.onProgress?.(deck.id, outcome.status, outcome.error);
  }
  return outcomes;
}

/* ------------------------------------------------------------------ */
/* "Keep them local for now" choice (per account, stored on device)    */
/* ------------------------------------------------------------------ */

function readChoices(): Record<string, "kept-local"> {
  const storage = safeStorage();
  if (!storage) return {};
  try {
    const raw = JSON.parse(storage.getItem(IMPORT_CHOICE_KEY) ?? "{}") as unknown;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const result: Record<string, "kept-local"> = {};
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
      if (value === "kept-local") result[key] = value;
    }
    return result;
  } catch {
    return {};
  }
}

/** Generates a UUID for a new cloud deck row, with a fallback for older browsers. */
export function newEntityId(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === "function") return cryptoApi.randomUUID();
  const bytes = new Uint8Array(16);
  if (cryptoApi && typeof cryptoApi.getRandomValues === "function") {
    cryptoApi.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function hasChosenKeepLocal(userId: string | null | undefined): boolean {
  if (!userId) return false;
  return readChoices()[userId] === "kept-local";
}

export function rememberKeepLocalChoice(userId: string): void {
  if (!userId) return;
  const storage = safeStorage();
  if (!storage) return;
  try {
    storage.setItem(IMPORT_CHOICE_KEY, JSON.stringify({ ...readChoices(), [userId]: "kept-local" }));
  } catch {
    // Prompt may reappear next session if storage is unavailable.
  }
}
