import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { V3_STARTER_DECKS } from "../src/data/combatV3";
import { EXPERIMENTS, withExperiments, type Experiment } from "./v3BalanceExperiments";
import { BATCHES, makeScenarios, type Scenario } from "./v3BalanceScenarios";
import { runBatch, writeBalanceCsv, type BalanceResult } from "./simulateV3";

const { values } = parseArgs({ options: {
  experiments: { type: "string" }, stage: { type: "string" }, seed: { type: "string" }, out: { type: "string" },
  "baseline-dir": { type: "string" },
} });
const treatment = values.experiments ?? "control";
const experiments = treatment === "control" ? [] : [...treatment] as Experiment[];
if (experiments.some((id) => !(id in EXPERIMENTS)) || new Set(experiments).size !== experiments.length) {
  throw new Error("Select control or a unique combination of A, B, C and D");
}
const stage = values.stage ?? "individual";
const range = values.seed ?? "repeated";
if (!["repeated", "independent", "screening"].includes(range)) throw new Error("Select repeated, independent, or screening");
const seed = range === "screening" ? 2510600 : range === "independent" ? 1810600 : 890600;
const full = makeScenarios(seed, BATCHES);
const sample = full.filter((scenario) => scenario.pair % 5 === 0);
const curated: Scenario[] = makeScenarios(seed, BATCHES, {
  matches: 80,
  decks: { GUARDIAN: V3_STARTER_DECKS.GUARDIAN,
    SHADOW: [...V3_STARTER_DECKS.SHADOW.filter((id) => id !== "TE-042"), "TE-044"] },
}).map((scenario) => ({ ...scenario, strategies: { GUARDIAN: "Starter", SHADOW: "Finisher with early support" } }));
const scheduled = stage === "smoke" ? sample.filter((_, index) => Math.floor(index / 2) % 8 === 0).slice(0, 24)
  : stage === "individual" ? sample
  : stage === "curated" ? curated
  : stage === "full" ? full : undefined;
if (!scheduled) throw new Error("Select smoke, individual, curated, or full");
const out = values.out ?? join("test-results", "v3-1", `${stage}-${range}-${treatment}`);
mkdirSync(out, { recursive: true });
const prefix = out === "docs" ? `TIN_ELAKA_COMBAT_V3_1_${range.toUpperCase()}_` : "";
const file = (name: string) => join(out, prefix + name);

// Materialize the deck and lane inputs before applying any experiment.
const source = { seed, range, stage, treatment, policy: "G1 Normal", frozenDecks: true,
  scenarios: scheduled.map(({ decks, locations, strategies, theme }) => ({ decks, locations, strategies, theme })) };
const baselineDir = values["baseline-dir"];
if (baselineDir && (stage === "curated" || range === "screening")) {
  throw new Error("The published G1 baseline matches only the repeated or independent standard schedules");
}
const historical = baselineDir ? JSON.parse(readFileSync(join(
  baselineDir, `TIN_ELAKA_COMBAT_V3_G1_${range.toUpperCase()}_SIMULATION_RESULTS.json`,
), "utf8")) as BalanceResult : undefined;
const matched = historical && scheduled.map((scenario) => historical.schedule.find((row) =>
  row.batch === scenario.batch && row.pair === scenario.pair && row.seed === scenario.seed && row.first === scenario.initiative)?.winner);
if (matched?.some((winner) => !winner)) throw new Error("Could not match the published G1 schedule");

withExperiments(experiments, () => {
  const save = (result: object) => writeFileSync(file("SIMULATION_RESULTS.json"), JSON.stringify({ ...result, matchedControl: matched }, null, 2) + "\n");
  const result = runBatch(scheduled, save, source, "normal");
  if (historical && experiments.length === 0 && !result.failures.length &&
      !isDeepStrictEqual(result.schedule.map((row) => row.winner), matched)) throw new Error("Baseline outcomes changed");
  save(result);
  writeBalanceCsv(result, file);
  console.log(`${treatment} ${stage} ${range} · ${result.total.completed}/${scheduled.length} complete · ${result.failures.length} integrity failures`);
  if (result.failures.length) process.exitCode = 1;
});
