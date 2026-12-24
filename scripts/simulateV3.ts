import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { V3_CHARACTERS } from "../src/data/combatV3";
import { ALL_LOCATION_IDS, getLocationDefinition } from "../src/data/index";
import {
  characterName, measureScenario, newCardMetrics, newLocationMetrics, newSideMetrics,
} from "./v3BalanceMatch";
import { BATCHES, makeScenarios, SIDES, validateScenario, type Batch, type Locations, type Scenario } from "./v3BalanceScenarios";
import type { Side } from "../src/engine/types";
import { leaderDiagnostics } from "./v3LeaderDiagnostics";
import { renderBalanceReport } from "./v3BalanceReport";
import type { BotPolicy } from "../src/ai/simulate";
import { withExperiments } from "./v3BalanceExperiments";

type Winner = Side | "DRAW";
const outcomes = () => ({ GUARDIAN: 0, SHADOW: 0, DRAW: 0 });
function tally() {
  return { attempted: 0, completed: 0, outcomes: outcomes(), initiativeWins: 0, elapsedMs: 0,
    sides: { GUARDIAN: newSideMetrics(), SHADOW: newSideMetrics() } };
}
function add<T extends Record<string, number>>(target: T, delta: T) {
  for (const key of Object.keys(delta) as (keyof T)[]) target[key] = (target[key] + delta[key]) as T[keyof T];
}

export function interval95(wins: number, n: number): [number, number] | null {
  if (!n) return null;
  const p = wins / n;
  const z = 1.95996398454;
  const d = 1 + z * z / n;
  const center = (p + z * z / (2 * n)) / d;
  const spread = (z / d) * Math.sqrt((p * (1 - p) + z * z / (4 * n)) / n);
  return [Math.max(0, center - spread), Math.min(1, center + spread)];
}

function rate(wins: number, n: number) {
  return { wins, n, rate: n ? wins / n : null, interval95: interval95(wins, n) };
}

function view(row: ReturnType<typeof tally>) {
  const decided = row.completed - row.outcomes.DRAW;
  return {
    ...row,
    rates: {
      guardianAll: rate(row.outcomes.GUARDIAN, row.completed), shadowAll: rate(row.outcomes.SHADOW, row.completed),
      draw: rate(row.outcomes.DRAW, row.completed),
      guardianDecided: rate(row.outcomes.GUARDIAN, decided), shadowDecided: rate(row.outcomes.SHADOW, decided),
      initiativeDecided: rate(row.initiativeWins, decided),
    },
    averageMs: row.completed ? row.elapsedMs / row.completed : null,
    perMatch: Object.fromEntries(SIDES.map((side) => [side, Object.fromEntries(Object.entries(row.sides[side]).map(([key, value]) =>
      [key, row.completed ? value / row.completed : null]))])),
  };
}

export function runBatch(scenarios: readonly Scenario[], checkpoint: (result: object) => void, source: object, policy: BotPolicy = "legacy") {
  const started = performance.now();
  const cards = Object.fromEntries(V3_CHARACTERS.map((def) => [def.id, newCardMetrics()]));
  const location = Object.fromEntries(ALL_LOCATION_IDS.map((id) => [id, newLocationMetrics()]));
  const total = tally();
  const batches: Record<string, ReturnType<typeof tally>> = {};
  const themes: Record<string, ReturnType<typeof tally>> = {};
  const splits = { GUARDIAN: tally(), SHADOW: tally() };
  const strategies: Record<string, { side: Side; strategy: string; wins: number; losses: number; draws: number }> = {};
  const matchups: Record<string, ReturnType<typeof tally>> = {};
  const pairs = new Map<string, Partial<Record<Side, Winner>>>();
  const schedule: Array<{ batch: string; pair: number; seed: number; first: Side; winner?: Winner }> = [];
  const leaderCohorts: Record<string, { matches: number; win: number; loss: number; draw: number }> = {};
  const failures: Array<{ scenario: Scenario; error: string }> = [];
  const decisionTimes: number[] = [];
  const finish = () => {
    const sorted = [...decisionTimes].sort((a, b) => a - b);
    const percentile = (p: number) => sorted[Math.ceil(sorted.length * p) - 1] ?? null;
    const pairMetrics = Object.fromEntries(["all", ...Object.keys(batches)].map((batch) => {
      const rows = [...pairs.entries()].filter(([key, pair]) =>
        (batch === "all" || key.startsWith(`${batch}/`)) && pair.GUARDIAN && pair.SHADOW).map(([, pair]) => pair);
      const differences = rows.map((pair) => Number(pair.GUARDIAN === "GUARDIAN") - Number(pair.SHADOW === "GUARDIAN"));
      const effect = differences.length ? differences.reduce((sum, term) => sum + term, 0) / differences.length : null;
      const error = effect !== null && differences.length > 1 ? 1.96 * Math.sqrt(differences.reduce((sum, term) =>
        sum + (term - effect) ** 2, 0) / ((differences.length - 1) * differences.length)) : null;
      return [batch, { pairs: rows.length, resultChanged: rows.filter((row) => row.GUARDIAN !== row.SHADOW).length,
        directWinnerSwaps: rows.filter((row) => row.GUARDIAN !== row.SHADOW && row.GUARDIAN !== "DRAW" && row.SHADOW !== "DRAW").length,
        guardianWinRateDifferenceWithFirst: effect,
        differenceInterval95: error !== null && effect !== null ? [Math.max(-1, effect - error), Math.min(1, effect + error)] : null }];
    }));
    return {
      configuration: source, wallMs: performance.now() - started, total: view(total),
      decisionMs: { count: sorted.length, median: percentile(0.5), p95: percentile(0.95), max: sorted.at(-1) ?? null },
      batches: Object.fromEntries(Object.entries(batches).map(([key, row]) => [key, view(row)])),
      locationThemes: Object.fromEntries(Object.entries(themes).map(([key, row]) => [key, view(row)])),
      initiative: { GUARDIAN: view(splits.GUARDIAN), SHADOW: view(splits.SHADOW), paired: pairMetrics },
      strategies: Object.values(strategies).map((row) => ({ ...row, winRate: rate(row.wins, row.losses + row.wins) })),
      matchups: Object.fromEntries(Object.entries(matchups).map(([key, row]) => [key, row.outcomes])),
      cards, locations: location, leaderCohorts, schedule, failures,
    };
  };
  for (const scenario of scenarios) {
    const { batch, pair, seed, initiative, theme } = scenario;
    const row = { batch, pair, seed, first: initiative };
    const bucket = batches[batch] ??= tally();
    const matchup = batch === "B" || batch === "CUSTOM" ?
      matchups[`${scenario.strategies.GUARDIAN} / ${scenario.strategies.SHADOW}`] ??= tally() : undefined;
    const group = [total, bucket, splits[initiative], ...(theme ? [themes[theme] ??= tally()] : []), ...(matchup ? [matchup] : [])];
    for (const groupRow of group) groupRow.attempted++;
    try {
      const result = measureScenario(scenario, policy);
      decisionTimes.push(...result.decisionTimes);
      schedule.push({ ...row, winner: result.winner });
      const pairRow = pairs.get(`${batch}/${pair}`) ?? {};
      pairRow[initiative] = result.winner;
      pairs.set(`${batch}/${pair}`, pairRow);
      for (const groupRow of group) {
        groupRow.completed++;
        groupRow.outcomes[result.winner]++;
        groupRow.elapsedMs += result.elapsedMs;
        if (initiative === result.winner) groupRow.initiativeWins++;
        for (const side of SIDES) add(groupRow.sides[side], result.tactics[side]);
      }
      for (const [id, metrics] of Object.entries(result.cards)) add(cards[id]!, metrics);
      for (const [id, metrics] of Object.entries(result.locations)) add(location[id]!, metrics);
      for (const [id, side] of [["TE-001:guardian", "GUARDIAN"], ["TE-002:shadow", "SHADOW"]] as const) {
        const leader = result.cards[id];
        if (!leader) continue;
        const cohort = leader.turn6Deployments ? "turn6" : leader.deployed ? "earlier" : leader.drawn ? "drawn-unplayed" : "undrawn";
        const row = leaderCohorts[`${batch}/${id}/${cohort}`] ??= { matches: 0, win: 0, loss: 0, draw: 0 };
        row.matches++;
        row[result.winner === "DRAW" ? "draw" : result.winner === side ? "win" : "loss"]++;
      }
      if (batch === "B" || batch === "CUSTOM") for (const side of SIDES) {
        const strategy = scenario.strategies[side];
        const statistic = strategies[`${side}/${strategy}`] ??= { side, strategy, wins: 0, losses: 0, draws: 0 };
        statistic[result.winner === "DRAW" ? "draws" : result.winner === side ? "wins" : "losses"]++;
      }
    } catch (error) {
      schedule.push(row);
      failures.push({ scenario, error: error instanceof Error ? error.message : String(error) });
    }
    if (total.attempted % 100 === 0) {
      checkpoint(finish());
      console.log(`${total.attempted}/${scenarios.length} attempted · ${total.completed} completed · ${failures.length} failures`);
    }
  }
  return finish();
}

export type BalanceResult = ReturnType<typeof runBatch>;

const csv = (rows: Array<Record<string, unknown>>) => [
  Object.keys(rows[0]!).join(","),
  ...rows.map((row) => Object.values(row).map((item) => {
    if (item === null || item === undefined) return "";
    if (typeof item === "number") return Number(item.toFixed(6));
    return `"${String(item).replaceAll('"', '""')}"`;
  }).join(",")),
].join("\n") + "\n";

function main() {
  const { values } = parseArgs({ options: {
    smoke: { type: "boolean" }, seed: { type: "string" }, matches: { type: "string" },
    batch: { type: "string" }, decks: { type: "string" }, out: { type: "string" }, "report-only": { type: "boolean" },
    g1: { type: "string" },
  } });
  const g1 = values.g1?.toUpperCase();
  if (g1 && !["REPEATED", "INDEPENDENT", "BASELINE"].includes(g1)) throw new Error("G1 must be repeated, independent, or baseline");
  const policy = g1 === "REPEATED" || g1 === "INDEPENDENT" ? "normal" : "legacy";
  const seed = Number(values.seed ?? (g1 === "INDEPENDENT" ? 1810600 : 890600));
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error("Seed must be an unsigned 32-bit integer");
  const matches = Number(values.matches ?? (values.smoke ? 24 : 1000));
  if (!Number.isSafeInteger(matches) || matches <= 0) throw new Error("Match count must be a positive integer");
  const batch = values.batch?.toUpperCase() as Batch | undefined;
  if (batch && !(batch in BATCHES)) throw new Error("Batch must be A, B, C or D");
  if (batch && values.decks) throw new Error("Select a standard batch or a custom deck file");
  const counts = { A: 0, B: 0, C: 0, D: 0 };
  if (batch) counts[batch] = matches;
  else if (!values.decks) {
    counts.A = Math.floor(matches * 0.2);
    counts.C = Math.floor(matches * 0.2);
    counts.D = Math.floor(matches * 0.2);
    counts.B = matches - counts.A - counts.C - counts.D;
    if (values.smoke && !values.matches) Object.assign(counts, { A: 2, B: 8, C: 12, D: 2 });
  }
  const supplied = values.decks ? JSON.parse(readFileSync(values.decks, "utf8")) as {
    GUARDIAN: string[]; SHADOW: string[]; locations?: Locations;
  } : undefined;
  const custom = supplied && { decks: { GUARDIAN: supplied.GUARDIAN, SHADOW: supplied.SHADOW }, matches, locations: supplied.locations };
  const scenarios = makeScenarios(seed, counts, custom);
  for (const scenario of scenarios) validateScenario(scenario);
  const out = values.out ?? join("test-results", "v3-balance");
  mkdirSync(out, { recursive: true });
  const prefix = g1 ? `TIN_ELAKA_COMBAT_V3_G1_${g1}_` : "TIN_ELAKA_COMBAT_V3_";
  const file = (name: string) => join(out, prefix + name);
  const save = (data: object) => writeFileSync(file("SIMULATION_RESULTS.json"), JSON.stringify(data, null, 2) + "\n");
  const result = values["report-only"]
    ? JSON.parse(readFileSync(file("SIMULATION_RESULTS.json"), "utf8")) as BalanceResult
    : runBatch(scenarios, save, { rules: "3.0", policies: `${policy}/${policy}`, seed, counts, custom,
      pairDesign: "Same seed, decks, lanes and reveal order. Initial initiative reversed.", definitions: V3_CHARACTERS.length }, policy);
  const diagnostics = leaderDiagnostics(890699);
  save({ ...result, diagnostics: { seed: 890699, kind: "Scripted turn-six board", results: diagnostics } });
  if (!g1) writeFileSync(file("BALANCE_REPORT.md"), renderBalanceReport(result, diagnostics));
  writeBalanceCsv(result, file);
  console.log(`${result.total.completed}/${result.total.attempted} completed in ${(result.wallMs / 1000).toFixed(2)}s · ${result.failures.length} failures · ${diagnostics.length} separate leader fixtures`);
  if (result.failures.length) process.exitCode = 1;
}

export function writeBalanceCsv(result: BalanceResult, file: (name: string) => string) {
  writeFileSync(file("CHARACTER_METRICS.csv"), csv(V3_CHARACTERS.map((def) => {
    const row = result.cards[def.id]!;
    const ratio = (value: number, n: number) => n ? value / n : null;
    return { identityId: def.identityId, variantId: def.id, name: characterName(def.identityId), faction: def.faction,
      printedEnergy: def.energy, printedAttack: def.attack, printedHp: def.hp, ...row,
      deploymentRateWhenDrawn: ratio(row.deployed, row.drawn), averageDeploymentTurn: ratio(row.deployTurn, row.deployed),
      deploymentRateWhenAffordable: ratio(row.deployed, row.affordableMatches),
      observedWinRate: ratio(row.win, row.deployed), winRateDecided: ratio(row.win, row.deployed - row.draw),
      noEffectRate: ratio(row.noEffect, row.activations), survivalRate: ratio(row.survived, row.deployed),
      hpEffectPerEnergy: ratio(row.basicDamageAllocated + row.directDamage + row.reactionDamage +
        row.healed + row.reinforced + row.preventedGranted, row.energy),
      insufficientDeploymentSample: row.deployed < 30,
    };
  })));
  writeFileSync(file("LOCATION_METRICS.csv"), csv(ALL_LOCATION_IDS.map((id) => {
    const row = result.locations[id]!;
    return { id, name: getLocationDefinition(id)?.name, ...row,
      guardianControlRate: row.appeared ? row.guardian / row.appeared : null,
      shadowControlRate: row.appeared ? row.shadow / row.appeared : null, neutralRate: row.appeared ? row.neutral / row.appeared : null,
    };
  })));
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) withExperiments([], main);
