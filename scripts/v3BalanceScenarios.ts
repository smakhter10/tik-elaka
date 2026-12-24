import { V3_BASELINE_CHARACTERS, V3_STARTER_DECKS, validateV3Deck } from "../src/data/combatV3";
import { ALL_LOCATION_IDS } from "../src/data/index";
import { shuffle } from "../src/engine/rng";
import type { Side, V3CardDefinition } from "../src/engine/types";

export const SIDES = ["GUARDIAN", "SHADOW"] as const;
export const BATCHES = { A: 200, B: 400, C: 200, D: 200 } as const;
export type Batch = keyof typeof BATCHES;
export type Locations = [string, string, string];
export const STRATEGIES = ["Aggressive damage", "Defensive protection", "Healing and sustain",
  "Reactivation and support", "Low-Energy swarm", "High-Energy finishers", "Balanced mixed"] as const;

export interface Scenario {
  batch: Batch | "CUSTOM";
  pair: number;
  seed: number;
  initiative: Side;
  decks: Record<Side, readonly string[]>;
  strategies: Record<Side, string>;
  locations?: Locations;
  theme?: string;
}

const THEMES: ReadonlyArray<[string, Locations]> = [
  ["Prevention", ["TE-L08", "TE-L09", "TE-L14"]],
  ["Movement", ["TE-L03", "TE-L04", "TE-L10"]],
  ["Healing", ["TE-L01", "TE-L12", "TE-L06"]],
  ["Reinforcement", ["TE-L11", "TE-L13", "TE-L17"]],
  ["Resources", ["TE-L05", "TE-L18", "TE-L16"]],
  ["Final scoring", ["TE-L02", "TE-L07", "TE-L15"]],
];

function priority(card: V3CardDefinition, strategy: number): number {
  const { energy, attack, hp } = card;
  const ability = card.ability.description.toLowerCase();
  const has = (pattern: RegExp) => Number(pattern.test(ability));
  switch (strategy) {
    case 0: return attack / energy * 3 + 3 * has(/damage|overflow|\+\d atk/);
    case 1: return hp / energy * 2 + 4 * has(/ward|full shield|reduce/);
    case 2: return hp / energy + 5 * has(/heal|reinforce|drain/);
    case 3: return 10 * has(/reactivat/) + 4 * has(/ally|allies|summon/) + attack / energy;
    case 4: return 10 - energy * 2 + 3 * has(/summon|draw|move/);
    case 5: return 2 * energy + attack + hp * 0.5;
    default: return (attack + hp) / energy + 2 * has(/draw|ward|heal|reactivat/);
  }
}

function strategyDeck(side: Side, strategy: number, pair: number, seed: number, withLeader = false): string[] {
  const pool = V3_BASELINE_CHARACTERS.filter((card) => card.faction === side);
  const ranked = shuffle(pool, seed).items.sort((a, b) => priority(b, strategy) - priority(a, strategy));
  const picked = new Set<string>();
  if (withLeader) picked.add(side === "GUARDIAN" ? "TE-001" : "TE-002");
  // Rotate three flex slots independently of the profile. Inclusion is measured separately from deployment.
  for (let i = 0; i < 3; i++) picked.add(pool[(pair * 3 + i) % pool.length]!.identityId);
  if (strategy === 3) picked.add(side === "GUARDIAN" ? "TE-050" : "TE-017");
  for (const card of ranked.filter((card) => card.energy <= 2).slice(0, strategy === 5 ? 3 : 4)) picked.add(card.identityId);
  for (const card of ranked) {
    if (picked.size === 12) break;
    picked.add(card.identityId);
  }
  return [...picked];
}

export function makeScenarios(seed: number, counts: Record<Batch, number>, custom?: {
  decks: Record<Side, readonly string[]>; matches: number; locations?: Locations;
}): Scenario[] {
  const scenarios: Scenario[] = [];
  const run = (batch: Scenario["batch"], count: number, offset: number) => {
    for (let i = 0; i < count; i++) {
      const pair = Math.floor(i / 2);
      const matchSeed = (seed + offset + pair) >>> 0;
      const g = pair % 7;
      const s = Math.floor(pair / 7) % 7;
      let decks = V3_STARTER_DECKS;
      let strategies = { GUARDIAN: "Starter", SHADOW: "Starter" };
      let locations: Locations | undefined;
      let theme: string | undefined;
      if (batch === "B" || batch === "D") {
        const guardianProfile = batch === "D" ? (pair % 2 ? 1 : 5) : g;
        const shadowProfile = batch === "D" ? (pair % 2 ? 0 : 5) : s;
        decks = {
          GUARDIAN: strategyDeck("GUARDIAN", guardianProfile, pair, matchSeed, batch === "D"),
          SHADOW: strategyDeck("SHADOW", shadowProfile, pair, matchSeed ^ 0x9e3779b9, batch === "D"),
        };
        strategies = { GUARDIAN: STRATEGIES[guardianProfile]!, SHADOW: STRATEGIES[shadowProfile]! };
      } else if (batch === "C") {
        const fixture = THEMES[pair % THEMES.length]!;
        theme = fixture[0];
        locations = shuffle(fixture[1], matchSeed).items as Locations;
      } else if (batch === "CUSTOM" && custom) {
        decks = custom.decks;
        strategies = { GUARDIAN: "Custom Guardian", SHADOW: "Custom Shadow" };
        locations = custom.locations;
      }
      scenarios.push({ batch, pair, seed: matchSeed, initiative: SIDES[i % 2]!, decks, strategies, locations, theme });
    }
  };
  if (custom) run("CUSTOM", custom.matches, 500_000);
  else Object.entries(counts).forEach(([batch, count], index) => run(batch as Batch, count, index * 100_000));
  return scenarios;
}

export function validateScenario(scenario: Scenario): void {
  for (const side of SIDES) {
    const result = validateV3Deck(scenario.decks[side], side);
    if (!result.ok) throw new Error(`${side}: ${JSON.stringify(result.issues)}`);
  }
  if (scenario.locations && (new Set(scenario.locations).size !== 3 ||
    scenario.locations.some((id) => !ALL_LOCATION_IDS.includes(id)))) throw new Error("Expected three distinct location IDs");
}
