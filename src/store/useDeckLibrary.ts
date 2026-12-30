import { create } from "zustand";
import { STARTER_DECK } from "../data/index";
import { isValidDeck } from "../data/validate";
import type { Side } from "../engine/types";
import { loadDecks, safeStorage } from "../services/preferences";
import { practiceStarter } from "../services/practiceRules";
import type { CloudDeck } from "../services/account";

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
  /** Present on account cloud decks only. */
  cloud?: boolean;
  faction?: Side;
  revision?: number;
  sourceLocalId?: string | null;
}

export function cloudDeckAsSaved(deck: CloudDeck): SavedDeck {
  return {
    id: deck.id,
    name: deck.name,
    cards: [...deck.cardIds],
    cloud: true,
    faction: deck.faction,
    revision: deck.revision,
    sourceLocalId: deck.sourceLocalId,
  };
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

function selectionWithResources(
  selected: Record<Side, string>,
  decks: readonly SavedDeck[],
  cloudDecks: readonly SavedDeck[],
): Record<Side, string> {
  const ids = new Set<string>([STARTER.id, ...decks.map((deck) => deck.id), ...cloudDecks.map((deck) => deck.id)]);
  const next = { ...selected };
  for (const side of ["GUARDIAN", "SHADOW"] as const) {
    if (!ids.has(next[side])) next[side] = STARTER.id;
  }
  return next;
}

export type CloudDeckStatus = "idle" | "loading" | "ready" | "error";

interface DeckLibraryStore extends Library {
  /** Account cloud decks, kept only in memory and scoped to cloudOwnerId. */
  cloudOwnerId: string | null;
  cloudDecks: SavedDeck[];
  cloudStatus: CloudDeckStatus;

  save: (name: string, cards: string[], id?: string) => SavedDeck | null;
  remove: (id: string) => void;
  select: (side: Side, id: string) => void;

  setCloudLoading: (ownerId: string) => void;
  setCloudDecks: (ownerId: string, decks: CloudDeck[]) => void;
  setCloudError: (ownerId: string) => void;
  upsertCloudDeck: (ownerId: string, deck: CloudDeck) => void;
  removeCloudDeck: (ownerId: string, id: string) => void;
  clearCloudDecks: () => void;
}

export const useDeckLibrary = create<DeckLibraryStore>((set, get) => ({
  ...readLibrary(),
  cloudOwnerId: null,
  cloudDecks: [],
  cloudStatus: "idle",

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
    const { decks, selected, cloudDecks } = get();
    const known = id === STARTER.id || decks.some((deck) => deck.id === id) || cloudDecks.some((deck) => deck.id === id);
    if (!known) return;
    set(persist({ decks, selected: { ...selected, [side]: id } }));
  },

  setCloudLoading: (ownerId) => {
    const st = get();
    if (st.cloudOwnerId !== ownerId) {
      set({ cloudOwnerId: ownerId, cloudDecks: [], cloudStatus: "loading" });
      return;
    }
    set({ cloudStatus: "loading" });
  },

  setCloudDecks: (ownerId, cloudDecks) => {
    const st = get();
    const saved = cloudDecks.map(cloudDeckAsSaved);
    const selected = selectionWithResources(st.selected, st.decks, saved);
    set({
      cloudOwnerId: ownerId,
      cloudDecks: saved,
      cloudStatus: "ready",
      ...(selected.GUARDIAN !== st.selected.GUARDIAN || selected.SHADOW !== st.selected.SHADOW
        ? persist({ decks: st.decks, selected })
        : { selected }),
    });
  },

  setCloudError: (ownerId) => {
    if (get().cloudOwnerId !== ownerId) return;
    set({ cloudStatus: "error" });
  },

  upsertCloudDeck: (ownerId, deck) => {
    const st = get();
    if (st.cloudOwnerId !== ownerId) return;
    const saved = cloudDeckAsSaved(deck);
    const exists = st.cloudDecks.some((item) => item.id === saved.id);
    set({
      cloudDecks: exists ? st.cloudDecks.map((item) => item.id === saved.id ? saved : item) : [saved, ...st.cloudDecks],
      cloudStatus: "ready",
    });
  },

  removeCloudDeck: (ownerId, id) => {
    const st = get();
    if (st.cloudOwnerId !== ownerId) return;
    const cloudDecks = st.cloudDecks.filter((deck) => deck.id !== id);
    const selected = selectionWithResources(st.selected, st.decks, cloudDecks);
    set({
      cloudDecks,
      ...(selected.GUARDIAN !== st.selected.GUARDIAN || selected.SHADOW !== st.selected.SHADOW
        ? persist({ decks: st.decks, selected })
        : { selected }),
    });
  },

  clearCloudDecks: () => {
    const st = get();
    const selected = selectionWithResources(st.selected, st.decks, []);
    const changed = selected.GUARDIAN !== st.selected.GUARDIAN || selected.SHADOW !== st.selected.SHADOW;
    set({
      cloudOwnerId: null,
      cloudDecks: [],
      cloudStatus: "idle",
      ...(changed ? persist({ decks: st.decks, selected }) : { selected }),
    });
  },
}));

/** Test-only helper restoring the local-only library state between tests. */
export function resetDeckLibraryForTests(): void {
  const library = readLibrary();
  useDeckLibrary.setState({
    decks: library.decks,
    selected: library.selected,
    cloudOwnerId: null,
    cloudDecks: [],
    cloudStatus: "idle",
  });
}
