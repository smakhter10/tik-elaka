import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { chooseNormalPlan, type V3PlanAudit } from "../src/ai/normalBot";
import { initialBotRng } from "../src/ai/simulate";
import { V3_STARTER_DECKS } from "../src/data/combatV3";
import { applyCommand, resolveNext } from "../src/engine/gameEngine";
import { createMatch, getPlayerView } from "../src/engine/gameState";
import { shuffle } from "../src/engine/rng";
import { getLaneScores } from "../src/engine/scoring";
import type { GameEvent, LaneIndex, MatchState, PlannedPlay, Side } from "../src/engine/types";
import { auditBoard, measureScenario } from "./v3BalanceMatch";
import { BATCHES, makeScenarios, SIDES, type Locations, type Scenario } from "./v3BalanceScenarios";
import { withExperiments } from "./v3BalanceExperiments";

type Winner = Side | "DRAW";
type Trace = Parameters<V3PlanAudit["report"]>[0];
type Plans = Record<Side, PlannedPlay[]>;
const leader = { GUARDIAN: "TE-001", SHADOW: "TE-002" } as const;

function command(state: MatchState, order: Parameters<typeof applyCommand>[1]) {
  const next = applyCommand(state, order);
  if (next.error) throw new Error(next.error);
  return next.state;
}

function lock(state: MatchState, side: Side, plays: PlannedPlay[]) {
  for (const play of plays) state = command(state, { type: "QUEUE_PLAY", side, ...play });
  return command(state, { type: "LOCK_PLAN", side });
}

function resolve(state: MatchState) {
  const events: GameEvent[] = [];
  for (let step = 0; state.phase === "RESOLVE"; step++) {
    if (step >= 40) throw new Error("Follow-up replay stalled");
    const result = resolveNext(state);
    events.push(...result.events);
    state = result.state;
  }
  auditBoard(state);
  return { state, events };
}

function lockedOutcome(state: MatchState, plans: Plans, side: Side, lane?: LaneIndex) {
  const outcome = resolve(lock(lock(state, "GUARDIAN", plans.GUARDIAN), "SHADOW", plans.SHADOW));
  if (!outcome.state.result) throw new Error("Expected a completed final-turn counterfactual");
  const winner = outcome.state.result.winner;
  const score = winner === side ? 1 : winner === "DRAW" ? 0 : -1;
  const claimed = lane === undefined ? undefined : outcome.state.result.lanes[lane]?.claimedBy;
  return { winner, score, claimed, events: outcome.events };
}

function leaderStudy(output: string, limit: number, baseline: string) {
  const dataset = JSON.parse(readFileSync(baseline, "utf8")) as {
    configuration: { seed: number; counts: typeof BATCHES };
    schedule: { seed: number; first: Side; winner: Winner }[];
  };
  const scenarios = makeScenarios(dataset.configuration.seed, dataset.configuration.counts);
  const results = SIDES.map((side) => ({
    id: leader[side], side, draws: 0, plays: 0, finalInHand: 0, finalLegal: 0, noEnergy: 0, noSlot: 0,
    affordableBeforeSix: 0, firstDrawnDuringFinalResolution: 0,
    legalSingles: 0, shortlistedSingles: 0, positionsShortlisted: 0, oneLaneResponseAvailable: 0,
    robustBetterThanChoice: 0, robustBetterButPruned: 0, trueBetterVsFrozen: 0,
    trueBetterButPruned: 0, finalPlays: 0, improvedWhenPlayed: 0, tiedWhenPlayed: 0, worseWhenPlayed: 0,
    playedVsPassImproved: 0, playedVsPassTied: 0, playedVsPassWorse: 0,
    beforeLanes: [0, 0, 0, 0], playedResults: { win: 0, loss: 0, draw: 0 },
  }));
  const examples: object[] = [];
  let matches = 0;
  for (const scenario of scenarios.slice(0, limit)) {
    const rng = initialBotRng(scenario.seed);
    let state = command(createMatch({
      rules: "V3", guardianDeck: [...scenario.decks.GUARDIAN], shadowDeck: [...scenario.decks.SHADOW],
      locationIds: scenario.locations, initialInitiative: scenario.initiative,
    }, scenario.seed), { type: "START_MATCH" });
    const drawn = new Set<Side>();
    for (let turn = 1; turn <= 6; turn++) {
      const before = state;
      const plans: Plans = { GUARDIAN: [], SHADOW: [] };
      const traces: Partial<Record<Side, Trace>> = {};
      const inHand: Partial<Record<Side, string>> = {};
      for (const row of results) {
        const side = row.side;
        const card = state.players[side].hand.find(({ definitionId }) => definitionId === row.id);
        if (card) {
          inHand[side] = card.instanceId;
          if (!drawn.has(side)) {
            drawn.add(side);
            row.draws++;
          }
          if (turn < 6 && state.players[side].energy >= 6 && state.lanes.some((lane) => lane.units[side].includes(null))) {
            row.affordableBeforeSix++;
          }
        }
        const audit: V3PlanAudit | undefined = turn === 6 && card
          ? { inspectCardId: card.instanceId, report: (trace) => { traces[side] = trace; } } : undefined;
        plans[side] = chooseNormalPlan(getPlayerView(state, side), rng[side], undefined, audit, "legacy").plays;
        if (plans[side].some((play) => play.cardInstanceId === card?.instanceId)) row.plays++;
        state = lock(state, side, plans[side]);
      }
      const outcome = resolve(state);
      state = outcome.state;
      for (const row of results) {
        if (!drawn.has(row.side) && outcome.events.some((event) => event.type === "CARD_DRAWN" &&
          event.actor === row.side && event.data?.definitionId === row.id)) {
          drawn.add(row.side);
          row.draws++;
          if (turn === 6) row.firstDrawnDuringFinalResolution++;
        }
      }
      if (turn < 6) continue;
      const published = dataset.schedule[matches];
      if (published?.seed !== scenario.seed || published.first !== scenario.initiative || published.winner !== state.result?.winner) {
        throw new Error(`Baseline replay mismatch at ${scenario.batch}/${scenario.seed}/${scenario.initiative}`);
      }
      for (const row of results) {
        const { side } = row;
        const trace = traces[side];
        const id = inHand[side];
        if (!trace || !id) continue;
        row.finalInHand++;
        if (!trace.inspected.length) {
          if (before.players[side].energy < 6) row.noEnergy++;
          else row.noSlot++;
          continue;
        }
        row.finalLegal++;
        row.legalSingles += trace.inspected.length;
        row.shortlistedSingles += trace.inspected.filter((plan) => plan.shortlisted).length;
        if (trace.inspected.some((plan) => plan.shortlisted)) row.positionsShortlisted++;
        if (trace.responses) row.oneLaneResponseAvailable++;
        if (trace.inspected.some((plan) => plan.score > trace.chosenScore + 1e-8)) row.robustBetterThanChoice++;
        if (trace.inspected.some((plan) => !plan.shortlisted && plan.score > trace.chosenScore + 1e-8)) row.robustBetterButPruned++;
        const actualWinner = state.result!.winner;
        const actualScore = actualWinner === side ? 1 : actualWinner === "DRAW" ? 0 : -1;
        const played = plans[side].find((play) => play.cardInstanceId === id);
        if (!played) {
          const beneficial = trace.inspected.filter((plan) => lockedOutcome(before, { ...plans, [side]: plan.plays }, side).score > actualScore);
          if (beneficial.length) {
            row.trueBetterVsFrozen++;
            if (beneficial.some((plan) => !plan.shortlisted)) row.trueBetterButPruned++;
            if (examples.filter((example) => "side" in example && example.side === side).length < 8) {
              examples.push({ batch: scenario.batch, seed: scenario.seed, initiative: scenario.initiative, side,
                actualWinner, chosen: plans[side], better: beneficial, locations: before.lanes.map((lane) => lane.location.definitionId) });
            }
          }
          continue;
        }
        row.finalPlays++;
        row.playedResults[actualScore > 0 ? "win" : actualScore < 0 ? "loss" : "draw"]++;
        const scores = getLaneScores(before);
        const enemy = side === "GUARDIAN" ? "SHADOW" : "GUARDIAN";
        row.beforeLanes[scores[side].filter((hp, lane) => hp > scores[enemy][lane]!).length]!++;
        const alternative = [...trace.finalists].filter((plan) =>
          !plan.plays.some((play) => play.cardInstanceId === id)).sort((a, b) => b.score - a.score)[0]!;
        const without = lockedOutcome(before, { ...plans, [side]: alternative.plays }, side);
        const pass = lockedOutcome(before, { ...plans, [side]: [] }, side);
        row[actualScore > without.score ? "improvedWhenPlayed" : actualScore === without.score ? "tiedWhenPlayed" : "worseWhenPlayed"]++;
        row[actualScore > pass.score ? "playedVsPassImproved" : actualScore === pass.score ? "playedVsPassTied" : "playedVsPassWorse"]++;
      }
    }
    matches++;
    if (matches % 100 === 0) console.log(`Leader audit ${matches}/${limit}`);
  }
  writeFileSync(join(output, "leader-replay.json"), JSON.stringify({ matches, results, examples }, null, 2) + "\n");
}

const targets = ["TE-L17", "TE-L09", "TE-L12", "TE-L18", "TE-L08"] as const;
const controls = ["TE-L06", "TE-L05"] as const;
const companions: Locations[] = [
  ["TE-L01", "TE-L10", "TE-L15"], ["TE-L02", "TE-L03", "TE-L13"], ["TE-L04", "TE-L07", "TE-L11"],
];

function locationStudy(output: string, seeds: number, policy: "legacy" | "normal") {
  const comparisons = Object.fromEntries(targets.map((id) => [id, [] as object[]]));
  const diverse = makeScenarios(898_000, { A: 0, B: seeds * 2, C: 0, D: 0 });
  for (let i = 0; i < seeds; i++) for (const initiative of SIDES) {
    const seed = 897_000 + i;
    const trio = shuffle(companions[i % companions.length]!, seed).items;
    const focus = (i % 3) as LaneIndex;
    const control = controls[Math.floor(i / 3) % controls.length]!;
    const profile = i % 2 === 0 ? "Starter" : "Diverse";
    const decks = profile === "Starter" ? V3_STARTER_DECKS : diverse[i * 2]!.decks;
    const benchmark = (id: string) => {
      const locations = [...trio] as Locations;
      locations[focus] = id;
      const scenario: Scenario = {
        batch: "CUSTOM", pair: i, seed, initiative, decks,
        strategies: { GUARDIAN: "Starter", SHADOW: "Starter" }, locations,
      };
      const result = measureScenario(scenario, policy);
      return { winner: result.winner, lane: result.finalLanes[focus], metrics: result.locations[id] };
    };
    const base = benchmark(control);
    for (const target of targets) comparisons[target]!.push({
      seed, initiative, focus, control, profile, companions: trio.filter((_, index) => index !== focus),
      baseline: base, treatment: benchmark(target),
    });
  }
  writeFileSync(join(output, "matched-locations.json"), JSON.stringify({ seeds, comparisons }, null, 2) + "\n");
}

const { values } = parseArgs({ options: { study: { type: "string" }, out: { type: "string" }, limit: { type: "string" },
  strategic: { type: "boolean" }, baseline: { type: "string" } } });
const output = values.out ?? (values.strategic ? "test-results/g1-location-retest" : "test-results/v3-balance-followup");
mkdirSync(output, { recursive: true });
const study = values.study ?? "leaders";
const limit = Number(values.limit ?? (study === "leaders" ? 1000 : 48));
if (!Number.isInteger(limit) || limit <= 0) throw new Error("Limit must be a positive integer");
if (values.strategic && study !== "locations") throw new Error("Strategic mode is available for the matched location study");
withExperiments([], () => {
  if (study === "leaders") {
    if (!values.baseline) throw new Error("Use --baseline with the archived TIN_ELAKA_COMBAT_V3_SIMULATION_RESULTS.json");
    leaderStudy(output, Math.min(1000, limit), values.baseline);
  }
  else if (study === "locations") locationStudy(output, limit, values.strategic ? "normal" : "legacy");
  else throw new Error("Choose leaders or locations");
});
