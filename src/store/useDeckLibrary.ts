import { create } from "zustand";
import { STARTER_DECK } from "../data/index";
import { isValidDeck } from "../data/validate";
import type { Side } from "../engine/types";
import { loadDecks, safeStorage } from "../services/preferences";
import { practiceStarter } from "../services/practiceRules";

const KEY = "tin-elaka.deck-library.v1";
export const STARTER = { id: "starter", name: "The Awakening Starter", cards: STARTER_DECK };

export function starterDeck(side: Side, rules?: "V3"): SavedDeck {
  if (!rules) return STARTER;
  return { ...STARTER, cards: [...practiceStarter(side, rules)] };
}

export interface SavedDeck {
  id: string;
  name: string;
  cards: string[];
}

interface Library {
  decks: SavedDeck[];
  selected: Record<Side, string>;
}

function readLibrary(): Library {
  const selected: Record<Side, string> = { GUARDIAN: STARTER.id, SHADOW: STARTER.id };
  try {
    const text = safeStorage()?.getItem(KEY);
    if (text) {
      const stored = JSON.parse(text) as Partial<Library> | null;
      if (Array.isArray(stored?.decks)) {
        const ids = new Set([STARTER.id]);
        const decks = stored.decks.filter((deck) => {
          if (!deck || typeof deck.id !== "string" || ids.has(deck.id) ||
              typeof deck.name !== "string" || !deck.name.trim() ||
              !Array.isArray(deck.cards) || !isValidDeck(deck.cards)) return false;
          ids.add(deck.id);
          return true;
        });
        for (const side of ["GUARDIAN", "SHADOW"] as const) {
          const id = stored.selected?.[side];
          if (id && ids.has(id)) selected[side] = id;
        }
        return { decks, selected };
      }
    }
  } catch {
    // The legacy deck remains available if the library cannot be read.
  }

  const legacy = loadDecks();
  const decks: SavedDeck[] = [];
  for (const side of ["GUARDIAN", "SHADOW"] as const) {
    if (legacy[side].every((id, index) => STARTER_DECK[index] === id)) continue;
    const id = `legacy-${side}`;
    decks.push({ id, name: side === "GUARDIAN" ? "Saved Guardian Deck" : "Saved Shadow Deck", cards: legacy[side] });
    selected[side] = id;
  }
  return { decks, selected };
}

function persist(library: Library): Library {
  try { safeStorage()?.setItem(KEY, JSON.stringify(library)); }
  catch { /* Play still works with the in-memory library. */ }
  return library;
}

interface DeckLibraryStore extends Library {
  save: (name: string, cards: string[], id?: string) => SavedDeck | null;
  remove: (id: string) => void;
  select: (side: Side, id: string) => void;
}

export const useDeckLibrary = create<DeckLibraryStore>((set, get) => ({
  ...readLibrary(),
  save: (name, cards, id) => {
    if (!name.trim() || !isValidDeck(cards)) return null;
    const { decks, selected } = get();
    const existing = decks.find((deck) => deck.id === id);
    const saved = {
      id: existing?.id ?? globalThis.crypto.getRandomValues(new Uint32Array(4)).join("-"),
      name: name.trim().slice(0, 48),
      cards: [...cards],
    };
    set(persist({ selected, decks: existing ? decks.map((deck) => deck.id === saved.id ? saved : deck) : [...decks, saved] }));
    return saved;
  },
  remove: (id) => {
    const { decks, selected } = get();
    set(persist({
      decks: decks.filter((deck) => deck.id !== id),
      selected: {
        GUARDIAN: selected.GUARDIAN === id ? STARTER.id : selected.GUARDIAN,
        SHADOW: selected.SHADOW === id ? STARTER.id : selected.SHADOW,
      },
    }));
  },
  select: (side, id) => {
    const { decks, selected } = get();
    if (id !== STARTER.id && !decks.some((deck) => deck.id === id)) return;
    set(persist({ decks, selected: { ...selected, [side]: id } }));
  },
}));
