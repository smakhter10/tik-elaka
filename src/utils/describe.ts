import type {
  AbilityDefinition,
  Condition,
  Effect,
  LaneIndex,
  Side,
  Target,
  Trigger,
} from "../engine/types";

export const SIDE_LABEL: Record<Side, string> = {
  GUARDIAN: "Guardian",
  SHADOW: "Shadow",
};

export const FACTION_TITLE: Record<Side, string> = {
  GUARDIAN: "Alokjoti",
  SHADOW: "Chhayabahini",
};

export const FACTION_BLURB: Record<Side, string> = {
  GUARDIAN:
    "Guardians of light who shelter the three realms. Both factions share the same 36 Echo identities and identical rules.",
  SHADOW:
    "The King of Shadows' host, seeking to replace every legend with a reflection. Both factions share the same 36 Echo identities and identical rules.",
};

export const TRIGGER_LABEL: Record<Trigger, string> = {
  ON_DEPLOY: "On deploy",
  ON_DAMAGE_SURVIVED: "First time damaged and survives (once per match)",
  END_OF_TURN: "End of turn",
};

const TARGET_PHRASE: Record<Target, string> = {
  SELF: "itself",
  OTHER_ALLIES_HERE: "each other ally here",
  ENEMIES_HERE: "each enemy here",
  HIGHEST_HP_ENEMY_HERE: "the highest-HP enemy here",
  LOWEST_HP_ENEMY_HERE: "the lowest-HP enemy here",
  HIGHEST_POWER_NEWLY_DEPLOYED_ENEMY_HERE: "the highest-Attack newly deployed enemy here",
  NEWEST_NEWLY_DEPLOYED_ENEMY_HERE: "the newest newly deployed enemy here",
  NEWLY_DEPLOYED_ENEMIES_HERE: "each newly deployed enemy here",
  NEWLY_DEPLOYED_OTHER_ALLIES_HERE: "each other newly deployed ally here",
  OLDEST_OTHER_NEWLY_DEPLOYED_ALLY_HERE: "the oldest other newly deployed ally here",
  OLDEST_OTHER_ALLY_HERE: "the oldest other ally here",
  LOWEST_HP_OTHER_ALLY_HERE: "the lowest-HP other ally here",
  MOST_INJURED_OTHER_ALLY_HERE: "the most injured other ally here",
  MOST_INJURED_ALLY_AT_EACH_ADJACENT: "the most injured ally at each adjacent lane",
  LOWEST_HP_ALLY_AT_EACH_OTHER_LOCATION: "the lowest-HP ally at each other lane",
};

const CONDITION_PHRASE: Record<Condition["type"], string> = {
  ENEMIES_OUTNUMBER_ALL_ALLIES_HERE:
    "If enemies outnumber your entire friendly formation here (including this Echo)",
  NO_OTHER_ALLY_HERE: "If no other ally is here",
  OTHER_ALLY_HERE: "If another ally is here",
  LOCATION_SCORE_LOWER:
    "If your side's lane score is lower here (counting this Echo)",
  ENEMY_PRESENT_HERE: "If an enemy is here",
  AT_LEAST_TWO_ENEMIES_HERE: "If at least two enemies are here",
  AT_LEAST_TWO_OTHER_ALLIES_HERE: "If at least two other allies are here",
  ALLY_AT_ADJACENT: "If an ally is at an adjacent lane",
};

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/** Turn a typed effect into a readable sentence (derived from the data, never from prose). */
export function describeEffect(effect: Effect): string {
  switch (effect.type) {
    case "ADD_POWER": {
      const target = TARGET_PHRASE[effect.target];
      if (effect.target === "SELF") return `Gains +${effect.value} Attack.`;
      if (effect.target === "NEWLY_DEPLOYED_OTHER_ALLIES_HERE") {
        return `Gives each other newly deployed ally here +${effect.value} Attack this turn.`;
      }
      return `Gives ${target} +${effect.value} Attack.`;
    }
    case "REDUCE_POWER":
      return `Reduces ${TARGET_PHRASE[effect.target]} by ${effect.value} Attack this turn (minimum 0).`;
    case "DAMAGE":
      return `Deals ${effect.value} damage to ${TARGET_PHRASE[effect.target]}.`;
    case "HEAL":
      return `Heals ${TARGET_PHRASE[effect.target]} by ${effect.value} HP (up to maximum HP).`;
    case "ADD_MAX_AND_CURRENT_HP":
      return `Gives ${TARGET_PHRASE[effect.target]} +${effect.value} maximum and current HP.`;
    case "ADD_MAX_AND_CURRENT_HP_CAPPED":
      return `Gains +${effect.value} maximum and current HP (maximum +${effect.cap} total from this ability).`;
    case "ADD_MAX_HP_AND_HEAL":
      return `Gives ${TARGET_PHRASE[effect.target]} +${effect.maxHp} maximum and current HP, then heals it by ${effect.heal} HP.`;
    case "DRAW":
      return `Draws ${plural(effect.value, "card")}.`;
    case "SUMMON_TOKEN":
      return `Summons ${plural(effect.count, `${effect.power}/${effect.hp} blank Echo token`)} here.`;
    case "MOVE": {
      const who = effect.target === "SELF" ? "Moves itself" : `Moves ${TARGET_PHRASE[effect.target]}`;
      if (effect.mode === "RIGHT") {
        return `${who} one lane to the right if a slot is free there.`;
      }
      const gain = effect.gainPowerIfMoved ? `, then gains +${effect.gainPowerIfMoved} Attack if it moved` : "";
      return `${who} to the lower-scoring adjacent lane (left wins ties; fails if that lane is full)${gain}.`;
    }
    case "CONDITIONAL": {
      const condition = CONDITION_PHRASE[effect.condition.type];
      const then = effect.then.map((e) => lowerFirst(describeEffect(e))).join(" ");
      return `${condition}, ${then}`;
    }
    case "COPY_STRONGEST_ENEMY_POWER":
      return `Copies the current Attack of the strongest enemy here (maximum ${effect.max}); never lowers its own Attack.`;
    case "COPY_PRINTED_POWER_STRONGEST_OTHER_ALLY":
      return "Copies the printed Attack of the strongest other ally here if it is higher.";
    case "REDUCE_POWER_AND_DAMAGE":
      return `Reduces ${TARGET_PHRASE[effect.target]} by ${effect.power} Attack this turn and deals ${effect.damage} damage to it.`;
    case "OVERFLOW_DAMAGE":
      return `Launches a separate ${effect.value}-damage overflow attack at its current location (once per match).`;
    default: {
      const never: never = effect;
      return String(never);
    }
  }
}

export function describeEffects(effects: readonly Effect[]): string {
  return effects.map(describeEffect).join(" ");
}

export function describeAbility(ability: AbilityDefinition): string {
  const entry = describeEffects(ability.effects);
  const bonuses = (ability.combatBonuses ?? []).map(({ condition, value }) =>
    `${CONDITION_PHRASE[condition.type]} when basic combat begins, gains +${value} Attack for that turn.`,
  );
  return [entry ? `${TRIGGER_LABEL[ability.trigger]}. ${entry}` : "", ...bonuses].filter(Boolean).join(" ");
}

export function describeLane(lane: LaneIndex): string {
  return `Lane ${lane + 1}`;
}

export function laneName(index: number): string {
  return ["Left lane", "Middle lane", "Right lane"][index] ?? `Lane ${index + 1}`;
}

/** Human-readable summary of which side currently leads a lane. */
export function describeLaneLead(
  guardianScore: number,
  shadowScore: number,
): "GUARDIAN" | "SHADOW" | "TIE" {
  if (guardianScore > shadowScore) return "GUARDIAN";
  if (shadowScore > guardianScore) return "SHADOW";
  return "TIE";
}
