import {
  ALL_LOCATION_IDS,
  CHARACTERS,
  LOCATIONS,
  STARTER_DECKS,
} from "./index";
import type { Condition, Effect, Target, Trigger } from "../engine/types";

const TRIGGERS: Trigger[] = ["ON_DEPLOY", "ON_DAMAGE_SURVIVED", "END_OF_TURN"];

const TARGETS: Target[] = [
  "SELF",
  "OTHER_ALLIES_HERE",
  "ENEMIES_HERE",
  "HIGHEST_HP_ENEMY_HERE",
  "LOWEST_HP_ENEMY_HERE",
  "HIGHEST_POWER_NEWLY_DEPLOYED_ENEMY_HERE",
  "NEWEST_NEWLY_DEPLOYED_ENEMY_HERE",
  "NEWLY_DEPLOYED_ENEMIES_HERE",
  "NEWLY_DEPLOYED_OTHER_ALLIES_HERE",
  "OLDEST_OTHER_NEWLY_DEPLOYED_ALLY_HERE",
  "OLDEST_OTHER_ALLY_HERE",
  "LOWEST_HP_OTHER_ALLY_HERE",
  "MOST_INJURED_OTHER_ALLY_HERE",
  "MOST_INJURED_ALLY_AT_EACH_ADJACENT",
  "LOWEST_HP_ALLY_AT_EACH_OTHER_LOCATION",
];

const CONDITIONS: Condition["type"][] = [
  "ENEMIES_OUTNUMBER_ALL_ALLIES_HERE",
  "NO_OTHER_ALLY_HERE",
  "OTHER_ALLY_HERE",
  "LOCATION_SCORE_LOWER",
  "ENEMY_PRESENT_HERE",
  "AT_LEAST_TWO_ENEMIES_HERE",
  "AT_LEAST_TWO_OTHER_ALLIES_HERE",
  "ALLY_AT_ADJACENT",
];

const EFFECT_TYPES = [
  "ADD_POWER",
  "REDUCE_POWER",
  "DAMAGE",
  "HEAL",
  "ADD_MAX_AND_CURRENT_HP",
  "ADD_MAX_AND_CURRENT_HP_CAPPED",
  "ADD_MAX_HP_AND_HEAL",
  "DRAW",
  "SUMMON_TOKEN",
  "MOVE",
  "CONDITIONAL",
  "COPY_STRONGEST_ENEMY_POWER",
  "COPY_PRINTED_POWER_STRONGEST_OTHER_ALLY",
  "REDUCE_POWER_AND_DAMAGE",
  "OVERFLOW_DAMAGE",
];

function validateEffect(effect: Effect, where: string, errors: string[]): void {
  const e = effect as { type?: string; target?: string; condition?: { type?: string }; then?: Effect[] };
  if (!e || typeof e.type !== "string" || !EFFECT_TYPES.includes(e.type)) {
    errors.push(`${where}: unknown effect type "${String(e?.type)}"`);
    return;
  }
  if (e.target !== undefined && !TARGETS.includes(e.target as Target)) {
    errors.push(`${where}: unknown target "${e.target}"`);
  }
  if (e.type === "CONDITIONAL") {
    if (!e.condition || !CONDITIONS.includes(e.condition.type as Condition["type"])) {
      errors.push(`${where}: unknown condition "${String(e.condition?.type)}"`);
    }
    if (!Array.isArray(e.then)) {
      errors.push(`${where}: CONDITIONAL missing "then" effects`);
    } else {
      e.then.forEach((sub, i) => validateEffect(sub, `${where}.then[${i}]`, errors));
    }
  }
  if (e.type === "MOVE") {
    const mode = (effect as { mode?: string }).mode;
    if (mode !== "LOWER_ADJACENT_SCORE" && mode !== "RIGHT") {
      errors.push(`${where}: unknown move mode "${String(mode)}"`);
    }
  }
}

export interface ValidationReport {
  ok: boolean;
  errors: string[];
}

/** Validate all character, location and starter-deck definitions. */
export function validateAllDefinitions(): ValidationReport {
  const errors: string[] = [];

  if (CHARACTERS.length !== 36) {
    errors.push(`Expected 36 characters, found ${CHARACTERS.length}`);
  }
  if (LOCATIONS.length !== 18) {
    errors.push(`Expected 18 locations, found ${LOCATIONS.length}`);
  }

  const charIds = new Set<string>();
  for (const c of CHARACTERS) {
    const where = `character ${c.id}`;
    if (charIds.has(c.id)) errors.push(`Duplicate character id ${c.id}`);
    charIds.add(c.id);
    if (!c.id || !/^TE-\d{3}$/.test(c.id)) errors.push(`${where}: malformed id`);
    if (!c.name) errors.push(`${where}: missing name`);
    if (!Number.isInteger(c.energy) || c.energy < 1) errors.push(`${where}: invalid energy`);
    if (!Number.isInteger(c.attack) || c.attack < 0) errors.push(`${where}: invalid attack`);
    if (!Number.isInteger(c.hp) || c.hp < 1) errors.push(`${where}: invalid hp`);
    if (c.assets?.guardian !== null || c.assets?.shadow !== null) {
      errors.push(`${where}: prototype assets must be null`);
    }
    if (!c.ability || !TRIGGERS.includes(c.ability.trigger)) {
      errors.push(`${where}: invalid ability trigger`);
    } else {
      if (!c.ability.name) errors.push(`${where}: missing ability name`);
      if (!Array.isArray(c.ability.effects)) {
        errors.push(`${where}: missing ability effects`);
      } else {
        c.ability.effects.forEach((e, i) =>
          validateEffect(e, `${where}.ability.effects[${i}]`, errors),
        );
      }
    }
  }

  const locIds = new Set<string>();
  for (const l of LOCATIONS) {
    const where = `location ${l.id}`;
    if (locIds.has(l.id)) errors.push(`Duplicate location id ${l.id}`);
    locIds.add(l.id);
    if (!l.id || !/^TE-L\d{2}$/.test(l.id)) errors.push(`${where}: malformed id`);
    if (!l.name) errors.push(`${where}: missing name`);
    if (!l.abilityName) errors.push(`${where}: missing abilityName`);
    if (!l.description) errors.push(`${where}: missing description`);
    if (!ALL_LOCATION_IDS.includes(l.handler)) {
      errors.push(`${where}: unknown handler "${l.handler}"`);
    }
    if (l.assets?.guardian !== null || l.assets?.shadow !== null) {
      errors.push(`${where}: prototype assets must be null`);
    }
  }

  for (const deck of STARTER_DECKS) {
    if (deck.cards.length !== 12) {
      errors.push(`Starter deck "${deck.name}": expected 12 cards, got ${deck.cards.length}`);
    }
    if (new Set(deck.cards).size !== deck.cards.length) {
      errors.push(`Starter deck "${deck.name}": duplicate card ids`);
    }
    for (const id of deck.cards) {
      if (!charIds.has(id)) errors.push(`Starter deck "${deck.name}": unknown card ${id}`);
    }
  }

  return { ok: errors.length === 0, errors };
}

export function isValidDeck(cardIds: readonly string[]): boolean {
  return (
    cardIds.length === 12 &&
    new Set(cardIds).size === 12 &&
    cardIds.every((id) => CHARACTERS.some((c) => c.id === id))
  );
}
