import { STARTER_DECK } from "../data/index";
import { V3_STARTER_DECKS, getCharacterIdentity, validateV3Deck } from "../data/combatV3";
import { isValidDeck } from "../data/validate";
import type { Side } from "../engine/types";

/** Normal practice uses V3. The URL switch keeps the legacy game available. */
export function practiceRules(): "V3" | undefined {
  const requested = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("rules");
  return requested?.toLowerCase() === "v2" ? undefined : "V3";
}

export function practiceStarter(side: Side, rules?: "V3"): readonly string[] {
  return rules === "V3" ? V3_STARTER_DECKS[side] : STARTER_DECK;
}

export function deckProblem(cards: readonly string[], side: Side, rules?: "V3"): string | null {
  if (rules === "V3") {
    const result = validateV3Deck(cards, side);
    if (result.ok) return null;
    const incompatible = result.issues.find((issue) => issue.type === "WRONG_FACTION");
    if (incompatible?.type === "WRONG_FACTION") {
      const name = getCharacterIdentity(incompatible.identityId)?.name ?? incompatible.identityId;
      return `${name} is unavailable for ${side === "GUARDIAN" ? "Guardian" : "Shadow"}. Replace this Echo in Deck Builder.`;
    }
    if (result.issues.some((issue) => issue.type === "DUPLICATE_IDENTITY")) return "Remove duplicate Echoes.";
  } else if (isValidDeck([...cards])) {
    return null;
  }
  return "Add 12 distinct Echoes to play.";
}
