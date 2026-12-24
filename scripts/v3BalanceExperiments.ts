import { V3_1_ADJUSTMENTS, V3_BASELINE_CHARACTERS, V3_CHARACTERS } from "../src/data/combatV3";
import type { V3CardDefinition, V3DefinitionId } from "../src/engine/types";
import { healFormation, healFormationOrWard, shadowMuneiraEntry, V3_ABILITIES } from "../src/engine/v3Abilities";
import type { V3AbilityHandlers, V3AbilityRegistry } from "../src/engine/v3Combat";

export const EXPERIMENTS = {
  A: "TE-002:shadow", B: "TE-028:shadow", C: "TE-044:shadow", D: "TE-017:guardian",
} as const satisfies Record<string, V3DefinitionId>;
export type Experiment = keyof typeof EXPERIMENTS;

const darkCommand: V3AbilityHandlers = {
  COMBAT_START: (snapshot, source) => {
    const target = snapshot
      .filter((unit) => unit.owner !== source.owner && unit.lane === source.lane && unit.eligible)
      .sort((a, b) => b.attack - a.attack || a.deploymentSequence - b.deploymentSequence)[0];
    return target ? [{ targetId: target.instanceId, amount: -1 }] : [];
  },
};

export const EXPERIMENT_DEFINITIONS = {
  A: { energy: 5 },
  B: { description: "Combat-start: Reduce the highest-ATK eligible enemy attacker here by 1 ATK this turn on her deployment turn." },
  C: V3_1_ADJUSTMENTS.shadowShakib,
  D: V3_1_ADJUSTMENTS.guardianTahsaan,
} as const;

/** The harness runs synchronously per process. Mutate shared catalog rows so every lookup sees
 * the same treatment, then restore them even when a simulation asserts. */
export function withExperiments<T>(experiments: readonly Experiment[], run: () => T): T {
  const registry: V3AbilityRegistry = V3_ABILITIES;
  const restore: Array<() => void> = [];
  const selected = new Set(experiments);
  try {
    for (const [experiment, id] of Object.entries(EXPERIMENTS) as [Experiment, V3DefinitionId][]) {
      const card = V3_CHARACTERS.find((definition) => definition.id === id)!;
      const baseline = V3_BASELINE_CHARACTERS.find((definition) => definition.id === id)!;
      const original = { ...card };
      const handler = registry[card.ability.id]!;
      restore.push(() => {
        Object.assign(card, original);
        Object.assign(registry, { [card.ability.id]: handler });
      });
      Object.assign(card, baseline);
      if (experiment === "D") Object.assign(registry, { [card.ability.id]: {
        ON_DEPLOY: selected.has(experiment) ? healFormationOrWard : healFormation,
      } });
      if (experiment === "B") Object.assign(registry, { [card.ability.id]:
        selected.has(experiment) ? darkCommand : { ON_DEPLOY: shadowMuneiraEntry } });
      if (!selected.has(experiment)) continue;
      const base = EXPERIMENT_DEFINITIONS[experiment];
      const patch: Partial<V3CardDefinition> = "description" in base
        ? { ...("hp" in base ? { hp: base.hp } : {}), ability: {
          ...card.ability, description: base.description, timings: experiment === "B" ? ["COMBAT_START"] : ["ON_DEPLOY"],
        } }
        : base;
      Object.assign(card, patch);
    }
    return run();
  } finally {
    for (const reset of restore.reverse()) reset();
  }
}
