import { getCardDefinition } from "../../data/index";
import { gameplayArt } from "../../data/gameplayArt";
import type { Effect } from "../../engine/types";

const iconForEffect: Partial<Record<Effect["type"], readonly string[]>> = {
  DAMAGE: ["damage"],
  OVERFLOW_DAMAGE: ["reflection"],
  HEAL: ["healing"],
  ADD_POWER: ["power-gain"],
  REDUCE_POWER: ["power-loss"],
  REDUCE_POWER_AND_DAMAGE: ["power-loss", "damage"],
  ADD_MAX_AND_CURRENT_HP: ["hp"],
  ADD_MAX_AND_CURRENT_HP_CAPPED: ["hp"],
  ADD_MAX_HP_AND_HEAL: ["hp", "healing"],
  MOVE: ["movement"],
  SUMMON_TOKEN: ["summoning"],
  DRAW: ["draw-card"],
};

function effectIcons(effect: Effect): readonly string[] {
  return effect.type === "CONDITIONAL" ? effect.then.flatMap(effectIcons) : iconForEffect[effect.type] ?? [];
}

export function AbilityIcons({ definitionId }: { definitionId: string }) {
  const ability = getCardDefinition(definitionId)?.ability;
  if (!ability) return null;
  const icons = new Set(ability.effects.flatMap(effectIcons));
  if (ability.combatBonuses?.length) icons.add("power-gain");
  return <>{[...icons].map((icon) => (
    <img className="te-ability-icon" key={icon} alt=""
      src={gameplayArt(icon === "hp" ? "icons/hp-icon.webp" : `icons/abilities/${icon}-icon.webp`)} />
  ))}</>;
}
