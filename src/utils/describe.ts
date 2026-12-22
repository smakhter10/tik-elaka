import type {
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
  HIGHEST_POWER_ENEMY_HERE: "the highest-Power enemy here",
  NEWEST_ENEMY_HERE: "the newest enemy here",
  OLDEST_OTHER_ALLY_HERE: "the oldest other ally here",
  LOWEST_POWER_OTHER_ALLY_HERE: "the lowest-Power other ally here",
  LOWEST_HP_OTHER_ALLY_HERE: "the lowest-HP other ally here",
  MOST_INJURED_OTHER_ALLY_HERE: "the most injured other ally here",
  OLDEST_ALLY_AT_EACH_ADJACENT: "the oldest ally at each adjacent lane",
  LOWEST_POWER_ALLY_AT_EACH_OTHER_LOCATION: "the lowest-Power ally at each other lane",
};

const CONDITION_PHRASE: Record<Condition["type"], string> = {
  FEWER_ALLIES_HERE_THAN_ENEMIES:
    "If you have fewer other allies here than the opponent has enemies here",
  NO_OTHER_ALLY_HERE: "If no other ally is here",
  OTHER_ALLY_HERE: "If another ally is here",
  LOCATION_SCORE_LOWER:
    "If your side's lane score is lower here (counting this Echo)",
  ENEMY_PRESENT_HERE: "If an enemy is here",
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
      if (effect.target === "SELF") return `Gains +${effect.value} Power.`;
      if (effect.target === "OLDEST_ALLY_AT_EACH_ADJACENT" || effect.target === "LOWEST_POWER_ALLY_AT_EACH_OTHER_LOCATION") {
        return `Gives +${effect.value} Power to ${target}.`;
      }
      return `Gives ${target} +${effect.value} Power.`;
    }
    case "ADD_POWER_CAPPED": {
      if (effect.target === "SELF") {
        return `Gains +${effect.value} Power (maximum +${effect.cap} total from this ability).`;
      }
      return `Gives ${TARGET_PHRASE[effect.target]} +${effect.value} Power (maximum +${effect.cap} total from this ability).`;
    }
    case "REDUCE_POWER":
      return `Reduces ${TARGET_PHRASE[effect.target]} by ${effect.value} Power (minimum 0).`;
    case "DAMAGE":
      return `Deals ${effect.value} damage to ${TARGET_PHRASE[effect.target]}.`;
    case "HEAL":
      if (effect.target === "OLDEST_ALLY_AT_EACH_ADJACENT") {
        return `Heals the oldest ally at each adjacent lane by ${effect.value} HP.`;
      }
      return `Heals ${TARGET_PHRASE[effect.target]} by ${effect.value} HP (up to maximum HP).`;
    case "ADD_MAX_AND_CURRENT_HP":
      return `Gives ${TARGET_PHRASE[effect.target]} +${effect.value} maximum and current HP.`;
    case "DRAW":
      return `Draws ${plural(effect.value, "card")}.`;
    case "SUMMON_TOKEN":
      return `Summons ${plural(effect.count, `${effect.power}/${effect.hp} blank Echo token`)} here.`;
    case "MOVE": {
      const who = effect.target === "SELF" ? "Moves itself" : `Moves ${TARGET_PHRASE[effect.target]}`;
      if (effect.mode === "RIGHT") {
        return `${who} one lane to the right if a slot is free there.`;
      }
      const gain = effect.gainPowerIfMoved ? `, then gains +${effect.gainPowerIfMoved} Power if it moved` : "";
      return `${who} to the lower-scoring adjacent lane (left wins ties; fails if that lane is full)${gain}.`;
    }
    case "CONDITIONAL": {
      const condition = CONDITION_PHRASE[effect.condition.type];
      const then = effect.then.map((e) => lowerFirst(describeEffect(e))).join(" ");
      return `${condition}, ${then}`;
    }
    case "COPY_STRONGEST_ENEMY_POWER":
      return `Copies the current Power of the strongest enemy here (maximum ${effect.max}); never lowers its own Power.`;
    case "COPY_PRINTED_POWER_STRONGEST_OTHER_ALLY":
      return "Copies the printed Power of the strongest other ally here if it is higher.";
    case "GAIN_POWER_PER_OTHER_ALLY":
      return `Gains +1 Power for each other ally here (maximum +${effect.max}).`;
    case "REDUCE_POWER_AND_DAMAGE":
      return `Reduces ${TARGET_PHRASE[effect.target]} by ${effect.power} Power and deals ${effect.damage} damage to it.`;
    case "HEAL_AND_BUFF": {
      if (effect.target === "MOST_INJURED_OTHER_ALLY_HERE") {
        return `Heals the most injured other ally here by ${effect.heal} HP and gives it +${effect.power} Power (no effect if no other ally is wounded).`;
      }
      return `Heals ${TARGET_PHRASE[effect.target]} by ${effect.heal} HP and gives it +${effect.power} Power.`;
    }
    case "NAHID_RALLY":
      return "Gives each other ally here +1 Power, then gains +1 Power if at least two allies gained Power.";
    default: {
      const never: never = effect;
      return String(never);
    }
  }
}

export function describeEffects(effects: readonly Effect[]): string {
  return effects.map(describeEffect).join(" ");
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
