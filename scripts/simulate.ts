/**
 * Tin Elaka — deterministic batch simulation and telemetry.
 *
 * Usage:
 *   npm run sim                         # 1000 matches per suite, writes test-results/simulation-results.json
 *   npm run sim -- --matches=2000       # override matches per suite
 *   npm run sim -- --seed=12345         # override base seed
 *   npm run sim -- --out=path.json      # override JSON report path (use "none" to skip writing)
 *   npm run sim -- --json               # print only JSON to stdout
 *   npm run sim -- --mirror-only        # starter and varied Normal self-play
 *
 * Suites:
 *   1. normal-mirror-starter   Normal vs Normal, approved starter deck on both sides.
 *   2. normal-vs-random-starter Normal vs Random, sides swapped every match.
 *   3. normal-mirror-varied    Normal vs Normal, seeded random legal 12-card decks each match
 *                              (exercises the full 36-Echo and 18-Location pool).
 *
 * Match outcomes and events are deterministic. Wall-clock telemetry varies between runs.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ALL_CHARACTER_IDS,
  CHARACTER_BY_ID,
  CONTENT_VERSION,
  LOCATION_BY_ID,
  RULE_VERSION,
  STARTER_DECK,
} from "../src/data/index";
import { simulateMatch } from "../src/ai/simulate";
import type { BotPolicy, SimMatchOptions } from "../src/ai/simulate";
import type { GameEvent, Side } from "../src/engine/types";

/* ------------------------------------------------------------------ */
/* CLI arguments                                                       */
/* ------------------------------------------------------------------ */

interface CliOptions {
  matches: number;
  seed: number;
  out: string | null;
  jsonOnly: boolean;
  replayChecks: number;
  mirrorOnly: boolean;
}

function parseArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    matches: 1000,
    seed: 20260101,
    out: "test-results/simulation-results.json",
    jsonOnly: false,
    replayChecks: 25,
    mirrorOnly: false,
  };
  for (const arg of argv) {
    if (arg === "--mirror-only") {
      opts.mirrorOnly = true;
    } else if (arg === "--json") {
      opts.jsonOnly = true;
    } else if (arg.startsWith("--matches=")) {
      const n = Number(arg.slice("--matches=".length));
      if (!Number.isFinite(n) || n < 1) throw new Error("--matches must be a positive integer");
      opts.matches = Math.floor(n);
    } else if (arg.startsWith("--seed=")) {
      const n = Number(arg.slice("--seed=".length));
      if (!Number.isFinite(n)) throw new Error("--seed must be a number");
      opts.seed = Math.trunc(n) >>> 0;
    } else if (arg.startsWith("--out=")) {
      const value = arg.slice("--out=".length);
      opts.out = value === "" || value.toLowerCase() === "none" ? null : value;
    } else if (arg.startsWith("--replay-checks=")) {
      const n = Number(arg.slice("--replay-checks=".length));
      opts.replayChecks = Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: npm run sim -- [--matches=N] [--seed=N] [--out=path|none] [--json] [--replay-checks=N]",
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

/* ------------------------------------------------------------------ */
/* Deterministic helpers                                               */
/* ------------------------------------------------------------------ */

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Pick 12 distinct Echo IDs with a seeded PRNG (Fisher–Yates). */
function sampleDeck(rng: () => number): string[] {
  const pool = [...ALL_CHARACTER_IDS];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const a = pool[i] as string;
    pool[i] = pool[j] as string;
    pool[j] = a;
  }
  return pool.slice(0, 12);
}

function round(value: number, digits = 3): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

function pct(part: number, whole: number): number {
  return whole === 0 ? 0 : round((part / whole) * 100, 2);
}

/* ------------------------------------------------------------------ */
/* Telemetry                                                           */
/* ------------------------------------------------------------------ */

interface CardUsage {
  id: string;
  name: string;
  energy: number;
  deployments: number;
  matchesDeployedIn: number;
  deploymentsPerMatch: number;
  winsWithDeploymentBySide?: number;
  sideMatchesWithDeployment?: number;
  associatedWinPct?: number;
  deploymentsByTurn?: number[];
}

interface LocationUsage {
  id: string;
  name: string;
  appearances: number;
  triggers: number;
  triggerRate: number;
  /** DAMAGE_PREVENTED events attributed to this Location (TE-L08, TE-L09). */
  preventions: number;
  claimed?: number;
  neutral?: number;
  turnSixReversals?: number;
  finalHpMarginMean?: number;
}

interface SuiteReport {
  name: string;
  description: string;
  guardianPolicy: BotPolicy;
  shadowPolicy: BotPolicy;
  deckMode: "starter" | "varied";
  matches: number;
  seedBase: number;
  errors: number;
  playtest?: {
    completed: number;
    damage: number;
    healing: number;
    discardedPoolDamage: number;
    destroyed: number;
    turnSixReversals: number;
    processingMs: { total: number; median: number; p95: number; max: number };
    failures: { seed: number; kind: string; detail: string }[];
  };
  outcomes: {
    guardianWins: number;
    shadowWins: number;
    draws: number;
    guardianWinRatePct: number;
    shadowWinRatePct: number;
    drawRatePct: number;
  };
  /** Present for asymmetric matchups (Normal vs Random): results by policy, not by side. */
  matchup?: {
    normalWins: number;
    randomWins: number;
    draws: number;
    normalWinRatePct: number;
    normalWinRateExcludingDrawsPct: number;
  };
  initiative: {
    guardianStarted: number;
    shadowStarted: number;
    starterWins: number;
    starterLosses: number;
    starterDraws: number;
    starterWinRatePct: number;
    starterWinRateExcludingDrawsPct: number;
  };
  lanes: {
    claimDistribution: Record<string, number>;
    neutralLanes: number;
    avgClaimed: { guardian: number; shadow: number };
    avgFinalScoreByLane: { guardian: [number, number, number]; shadow: [number, number, number] };
    avgFinalHpByLane: { guardian: [number, number, number]; shadow: [number, number, number] };
    guardianLaneWinPct: [number, number, number];
    neutralLanePct: [number, number, number];
  };
  activity: {
    avgEventsPerMatch: number;
    avgPlaysPerMatch: number;
    avgPlaysBySide: { guardian: number; shadow: number };
    avgEmptyTurnsBySide: { guardian: number; shadow: number };
    avgPassTurns: number;
    avgRemovalsPerMatch: number;
    avgTokensSummonedPerMatch: number;
    avgMovesPerMatch: number;
    avgDamageEventsPerMatch: number;
    avgHealEventsPerMatch: number;
    avgCardsDrawnPerMatch: number;
    avgAbilitiesTriggeredPerMatch: number;
    avgLocationTriggersPerMatch: number;
    avgTurnsPlayed: number;
  };
  cards: {
    uniqueDeployed: number;
    totalDeployments: number;
    neverDeployed: string[];
    usage: CardUsage[];
  };
  locations: {
    uniqueAppeared: number;
    totalAppearances: number;
    neverAppeared: string[];
    usage: LocationUsage[];
  };
  determinism: {
    replaysChecked: number;
    mismatches: number;
  };
}

function runSuite(
  name: string,
  description: string,
  opts: {
    matches: number;
    seedBase: number;
    guardianPolicy: BotPolicy;
    shadowPolicy: BotPolicy;
    deckMode: "starter" | "varied";
    replayChecks: number;
  },
): { report: SuiteReport; hashes: Map<number, { state: string; events: string }>; matchOpts: Map<number, SimMatchOptions> } {
  const {
    matches,
    seedBase,
    guardianPolicy,
    shadowPolicy,
    deckMode,
    replayChecks,
  } = opts;

  const seeds = Array.from({ length: matches }, (_, i) => (seedBase + i * 7919) >>> 0);

  const cardDeployments = new Map<string, number>();
  const cardMatches = new Map<string, number>();
  const cardSideMatches = new Map<string, number>();
  const cardSideWins = new Map<string, number>();
  const cardTurns = new Map<string, number[]>();
  const locationOutcomes = new Map<string, { claimed: number; neutral: number; reversals: number; margin: number }>();
  const durations: number[] = [];
  const failures: NonNullable<SuiteReport["playtest"]>["failures"] = [];
  let damage = 0;
  let healing = 0;
  let discardedPoolDamage = 0;
  let reversals = 0;
  const locationAppearances = new Map<string, number>();
  const locationTriggers = new Map<string, number>();
  const locationPreventions = new Map<string, number>();

  const claimDistribution: Record<string, number> = {};
  const finalScores: Record<Side, [number, number, number]> = {
    GUARDIAN: [0, 0, 0],
    SHADOW: [0, 0, 0],
  };
  const finalHp: Record<Side, [number, number, number]> = {
    GUARDIAN: [0, 0, 0],
    SHADOW: [0, 0, 0],
  };
  const laneClaimed: Record<Side, [number, number, number]> = {
    GUARDIAN: [0, 0, 0],
    SHADOW: [0, 0, 0],
  };
  const laneNeutral: [number, number, number] = [0, 0, 0];

  let errors = 0;
  let guardianWins = 0;
  let shadowWins = 0;
  let draws = 0;
  let guardianStarted = 0;
  let shadowStarted = 0;
  let starterWins = 0;
  let starterLosses = 0;
  let starterDraws = 0;
  let neutralLanes = 0;
  let totalClaimedG = 0;
  let totalClaimedS = 0;

  let totalEvents = 0;
  let totalPlays = 0;
  let totalPlaysG = 0;
  let totalPlaysS = 0;
  let totalEmptyG = 0;
  let totalEmptyS = 0;
  let totalRemovals = 0;
  let totalTokens = 0;
  let totalMoves = 0;
  let totalDamageEvents = 0;
  let totalHealEvents = 0;
  let totalDrawn = 0;
  let totalAbilities = 0;
  let totalLocationTriggers = 0;
  let totalTurns = 0;
  let validMatches = 0;

  const hashes = new Map<number, { state: string; events: string }>();
  const matchOpts = new Map<number, SimMatchOptions>();

  for (let i = 0; i < matches; i++) {
    const seed = seeds[i] as number;
    const simOpts: SimMatchOptions = {
      guardianPolicy,
      shadowPolicy,
    };
    if (deckMode === "varied") {
      const deckRng = mulberry32((seed ^ 0x51ed270b) >>> 0);
      simOpts.guardianDeck = sampleDeck(deckRng);
      simOpts.shadowDeck = sampleDeck(deckRng);
    } else {
      simOpts.guardianDeck = [...STARTER_DECK];
      simOpts.shadowDeck = [...STARTER_DECK];
    }
    matchOpts.set(seed, simOpts);

    const started = performance.now();
    let res: ReturnType<typeof simulateMatch>;
    try {
      res = simulateMatch(seed, simOpts);
    } catch (error) {
      failures.push({ seed, kind: "exception", detail: String(error) });
      errors++;
      continue;
    } finally {
      durations.push(performance.now() - started);
    }
    if (i < replayChecks) {
      hashes.set(seed, {
        state: JSON.stringify(res.finalState),
        events: JSON.stringify(res.events),
      });
    }
    const result = res.finalState.result;
    if (res.error || !result || res.finalState.phase !== "FINISHED") {
      failures.push({ seed, kind: /plan:|lock:/.test(res.error ?? "") ? "invalid move" : "stalled", detail: res.error ?? "No finished result" });
      errors++;
      continue;
    }
    validMatches++;
    totalTurns += res.turnsPlayed;

    /* Outcomes */
    if (result.winner === "GUARDIAN") guardianWins++;
    else if (result.winner === "SHADOW") shadowWins++;
    else draws++;

    /* Initiative */
    const firstTurn = res.events.find((e) => e.type === "TURN_STARTED");
    const firstInitiative = firstTurn?.data?.initiative as Side | undefined;
    if (firstInitiative === "GUARDIAN") guardianStarted++;
    else if (firstInitiative === "SHADOW") shadowStarted++;
    if (firstInitiative) {
      if (result.winner === "DRAW") starterDraws++;
      else if (result.winner === firstInitiative) starterWins++;
      else starterLosses++;
    }

    /* Lanes */
    const key = `${result.claimed.GUARDIAN}-${result.claimed.SHADOW}`;
    claimDistribution[key] = (claimDistribution[key] ?? 0) + 1;
    totalClaimedG += result.claimed.GUARDIAN;
    totalClaimedS += result.claimed.SHADOW;
    for (const lane of result.lanes) {
      const l = lane.lane;
      finalScores.GUARDIAN[l] = (finalScores.GUARDIAN[l] as number) + lane.guardianScore;
      finalScores.SHADOW[l] = (finalScores.SHADOW[l] as number) + lane.shadowScore;
      finalHp.GUARDIAN[l] = (finalHp.GUARDIAN[l] as number) + lane.guardianHp;
      finalHp.SHADOW[l] = (finalHp.SHADOW[l] as number) + lane.shadowHp;
      if (lane.claimedBy === "NEUTRAL") {
        neutralLanes++;
        laneNeutral[l] = (laneNeutral[l] as number) + 1;
      } else {
        laneClaimed[lane.claimedBy][l] = (laneClaimed[lane.claimedBy][l] as number) + 1;
      }
    }

    const turnFive = res.events.find((e) => e.type === "SCORE_UPDATED" && e.turn === 5)?.data?.scores as Record<Side, number[]> | undefined;

    /* Location appearances */
    for (const lane of res.finalState.lanes) {
      const id = lane.location.definitionId;
      locationAppearances.set(id, (locationAppearances.get(id) ?? 0) + 1);
      const final = result.lanes[lane.lane]!;
      const stats = locationOutcomes.get(id) ?? { claimed: 0, neutral: 0, reversals: 0, margin: 0 };
      if (final.claimedBy === "NEUTRAL") stats.neutral++;
      else stats.claimed++;
      const margin = final.guardianHp - final.shadowHp;
      stats.margin += Math.abs(margin);
      if (turnFive && margin * (turnFive.GUARDIAN[lane.lane]! - turnFive.SHADOW[lane.lane]!) < 0) {
        stats.reversals++;
        reversals++;
      }
      locationOutcomes.set(id, stats);
    }

    /* Event telemetry */
    const deployedHere = new Set<string>();
    const deployedBySide: Record<Side, Set<string>> = { GUARDIAN: new Set(), SHADOW: new Set() };
    totalEvents += res.events.length;
    for (const event of res.events) {
      switch (event.type) {
        case "CARD_DEPLOYED": {
          const defId = event.data?.definitionId as string | undefined;
          if (defId) {
            cardDeployments.set(defId, (cardDeployments.get(defId) ?? 0) + 1);
            deployedHere.add(defId);
            if (event.actor) deployedBySide[event.actor].add(defId);
            const turns = cardTurns.get(defId) ?? [0, 0, 0, 0, 0, 0];
            turns[event.turn - 1] = (turns[event.turn - 1] ?? 0) + 1;
            cardTurns.set(defId, turns);
            totalPlays++;
            if (event.actor === "GUARDIAN") totalPlaysG++;
            else if (event.actor === "SHADOW") totalPlaysS++;
          }
          break;
        }
        case "PLAN_LOCKED": {
          if (event.data?.count === 0) {
            if (event.actor === "GUARDIAN") totalEmptyG++;
            else if (event.actor === "SHADOW") totalEmptyS++;
          }
          break;
        }
        case "CHARACTER_REMOVED":
          totalRemovals++;
          break;
        case "TOKEN_SUMMONED":
          totalTokens++;
          break;
        case "CHARACTER_MOVED":
          totalMoves++;
          break;
        case "HP_CHANGED": {
          const before = event.before ?? 0;
          const after = event.after ?? 0;
          if (after < before) {
            totalDamageEvents++;
            damage += before - after;
          } else if (after > before && event.data?.reason === "heal") {
            totalHealEvents++;
            healing += after - before;
          }
          break;
        }
        case "ATTACK_POOL":
          discardedPoolDamage += Number(event.data?.discarded ?? 0);
          break;
        case "CARD_DRAWN":
          totalDrawn++;
          break;
        case "ABILITY_TRIGGERED":
          totalAbilities++;
          break;
        case "LOCATION_TRIGGERED": {
          totalLocationTriggers++;
          const locId = event.data?.location as string | undefined;
          if (locId) locationTriggers.set(locId, (locationTriggers.get(locId) ?? 0) + 1);
          break;
        }
        case "DAMAGE_PREVENTED": {
          const locId = event.data?.location as string | undefined;
          if (locId) locationPreventions.set(locId, (locationPreventions.get(locId) ?? 0) + 1);
          break;
        }
        default:
          break;
      }
    }
    for (const side of ["GUARDIAN", "SHADOW"] as const) {
      for (const defId of deployedBySide[side]) {
        cardSideMatches.set(defId, (cardSideMatches.get(defId) ?? 0) + 1);
        if (result.winner === side) cardSideWins.set(defId, (cardSideWins.get(defId) ?? 0) + 1);
      }
    }
    for (const defId of deployedHere) {
      cardMatches.set(defId, (cardMatches.get(defId) ?? 0) + 1);
    }
  }

  /* Determinism replay check */
  let mismatches = 0;
  let replaysChecked = 0;
  for (const [seed, expected] of hashes) {
    const optsForSeed = matchOpts.get(seed) as SimMatchOptions;
    const replay = simulateMatch(seed, optsForSeed);
    replaysChecked++;
    if (
      JSON.stringify(replay.finalState) !== expected.state ||
      JSON.stringify(replay.events) !== expected.events
    ) {
      mismatches++;
    }
  }

  const safeValid = Math.max(1, validMatches);
  const cardUsage: CardUsage[] = ALL_CHARACTER_IDS.map((id) => {
    const def = CHARACTER_BY_ID[id];
    const deployments = cardDeployments.get(id) ?? 0;
    return {
      id,
      name: def?.name ?? id,
      energy: def?.energy ?? 0,
      deployments,
      matchesDeployedIn: cardMatches.get(id) ?? 0,
      deploymentsPerMatch: round(deployments / safeValid, 3),
      deploymentsByTurn: cardTurns.get(id) ?? [0, 0, 0, 0, 0, 0],
      winsWithDeploymentBySide: cardSideWins.get(id) ?? 0,
      sideMatchesWithDeployment: cardSideMatches.get(id) ?? 0,
      associatedWinPct: pct(cardSideWins.get(id) ?? 0, cardSideMatches.get(id) ?? 0),
    };
  }).sort((a, b) => b.deployments - a.deployments || a.id.localeCompare(b.id));

  const locationUsage: LocationUsage[] = Object.values(LOCATION_BY_ID)
    .map((def) => {
      const appearances = locationAppearances.get(def.id) ?? 0;
      const triggers = locationTriggers.get(def.id) ?? 0;
      const stats = locationOutcomes.get(def.id);
      return {
        id: def.id,
        name: def.name,
        appearances,
        triggers,
        triggerRate: appearances === 0 ? 0 : round(triggers / appearances, 3),
        preventions: locationPreventions.get(def.id) ?? 0,
        claimed: stats?.claimed ?? 0,
        neutral: stats?.neutral ?? 0,
        turnSixReversals: stats?.reversals ?? 0,
        finalHpMarginMean: round((stats?.margin ?? 0) / Math.max(1, appearances)),
      };
    })
    .sort((a, b) => b.appearances - a.appearances || a.id.localeCompare(b.id));

  const totalAppearances = locationUsage.reduce((sum, l) => sum + l.appearances, 0);
  const decided = starterWins + starterLosses;

  durations.sort((a, b) => a - b);
  const percentile = (p: number) => round(durations[Math.max(0, Math.ceil(durations.length * p) - 1)] ?? 0);
  const report: SuiteReport = {
    name,
    description,
    guardianPolicy,
    shadowPolicy,
    deckMode,
    matches,
    seedBase,
    errors,
    playtest: {
      completed: validMatches, damage, healing, discardedPoolDamage,
      destroyed: totalRemovals, turnSixReversals: reversals, failures,
      processingMs: { total: round(durations.reduce((a, b) => a + b, 0)), median: percentile(0.5), p95: percentile(0.95), max: percentile(1) },
    },
    outcomes: {
      guardianWins,
      shadowWins,
      draws,
      guardianWinRatePct: pct(guardianWins, validMatches),
      shadowWinRatePct: pct(shadowWins, validMatches),
      drawRatePct: pct(draws, validMatches),
    },
    initiative: {
      guardianStarted,
      shadowStarted,
      starterWins,
      starterLosses,
      starterDraws,
      starterWinRatePct: pct(starterWins, validMatches),
      starterWinRateExcludingDrawsPct: pct(starterWins, decided),
    },
    lanes: {
      claimDistribution: Object.fromEntries(
        Object.entries(claimDistribution).sort(([a], [b]) => a.localeCompare(b)),
      ),
      neutralLanes,
      avgClaimed: {
        guardian: round(totalClaimedG / safeValid, 3),
        shadow: round(totalClaimedS / safeValid, 3),
      },
      avgFinalScoreByLane: {
        guardian: finalScores.GUARDIAN.map((v) => round(v / safeValid, 3)) as [number, number, number],
        shadow: finalScores.SHADOW.map((v) => round(v / safeValid, 3)) as [number, number, number],
      },
      avgFinalHpByLane: {
        guardian: finalHp.GUARDIAN.map((v) => round(v / safeValid, 3)) as [number, number, number],
        shadow: finalHp.SHADOW.map((v) => round(v / safeValid, 3)) as [number, number, number],
      },
      guardianLaneWinPct: laneClaimed.GUARDIAN.map((v) => pct(v, validMatches)) as [number, number, number],
      neutralLanePct: laneNeutral.map((v) => pct(v, validMatches)) as [number, number, number],
    },
    activity: {
      avgEventsPerMatch: round(totalEvents / safeValid, 2),
      avgPlaysPerMatch: round(totalPlays / safeValid, 2),
      avgPlaysBySide: {
        guardian: round(totalPlaysG / safeValid, 2),
        shadow: round(totalPlaysS / safeValid, 2),
      },
      avgEmptyTurnsBySide: {
        guardian: round(totalEmptyG / safeValid, 2),
        shadow: round(totalEmptyS / safeValid, 2),
      },
      avgPassTurns: round((totalEmptyG + totalEmptyS) / safeValid, 2),
      avgRemovalsPerMatch: round(totalRemovals / safeValid, 2),
      avgTokensSummonedPerMatch: round(totalTokens / safeValid, 2),
      avgMovesPerMatch: round(totalMoves / safeValid, 2),
      avgDamageEventsPerMatch: round(totalDamageEvents / safeValid, 2),
      avgHealEventsPerMatch: round(totalHealEvents / safeValid, 2),
      avgCardsDrawnPerMatch: round(totalDrawn / safeValid, 2),
      avgAbilitiesTriggeredPerMatch: round(totalAbilities / safeValid, 2),
      avgLocationTriggersPerMatch: round(totalLocationTriggers / safeValid, 2),
      avgTurnsPlayed: round(totalTurns / safeValid, 2),
    },
    cards: {
      uniqueDeployed: cardUsage.filter((c) => c.deployments > 0).length,
      totalDeployments: totalPlays,
      neverDeployed: cardUsage.filter((c) => c.deployments === 0).map((c) => c.id),
      usage: cardUsage,
    },
    locations: {
      uniqueAppeared: locationUsage.filter((l) => l.appearances > 0).length,
      totalAppearances,
      neverAppeared: locationUsage.filter((l) => l.appearances === 0).map((l) => l.id),
      usage: locationUsage,
    },
    determinism: {
      replaysChecked,
      mismatches,
    },
  };

  return { report, hashes, matchOpts };
}

/* ------------------------------------------------------------------ */
/* Console formatting                                                  */
/* ------------------------------------------------------------------ */

function formatSuite(r: SuiteReport): string {
  const lines: string[] = [];
  const rule = "─".repeat(72);
  lines.push(rule);
  lines.push(`${r.name} — ${r.matches} matches (seed base ${r.seedBase})`);
  lines.push(`  ${r.description}`);
  lines.push(rule);
  lines.push(
    `  Outcomes        Guardian ${r.outcomes.guardianWins} (${r.outcomes.guardianWinRatePct}%) · Shadow ${r.outcomes.shadowWins} (${r.outcomes.shadowWinRatePct}%) · Draws ${r.outcomes.draws} (${r.outcomes.drawRatePct}%) · Errors ${r.errors}`,
  );
  if (r.matchup) {
    lines.push(
      `  Matchup         Normal ${r.matchup.normalWins}W-${r.matchup.randomWins}L-${r.matchup.draws}D → ${r.matchup.normalWinRatePct}% of all matches (${r.matchup.normalWinRateExcludingDrawsPct}% of decided)`,
    );
  }
  lines.push(
    `  Initiative      Guardian started ${r.initiative.guardianStarted} · Shadow started ${r.initiative.shadowStarted}`,
  );
  lines.push(
    `                  Turn-1 initiative side: ${r.initiative.starterWins}W-${r.initiative.starterLosses}L-${r.initiative.starterDraws}D → ${r.initiative.starterWinRatePct}% of all matches (${r.initiative.starterWinRateExcludingDrawsPct}% of decided)`,
  );
  lines.push(
    `  Lane claims     avg Guardian ${r.lanes.avgClaimed.guardian} · Shadow ${r.lanes.avgClaimed.shadow} · neutral lanes ${r.lanes.neutralLanes}`,
  );
  lines.push(
    `  Claim spreads   ${Object.entries(r.lanes.claimDistribution)
      .map(([k, v]) => `${k}: ${v}`)
      .join(" · ")}`,
  );
  lines.push(
    `  Avg final score G [${r.lanes.avgFinalScoreByLane.guardian.join(", ")}] · S [${r.lanes.avgFinalScoreByLane.shadow.join(", ")}]`,
  );
  lines.push(
    `  Avg final HP    G [${r.lanes.avgFinalHpByLane.guardian.join(", ")}] · S [${r.lanes.avgFinalHpByLane.shadow.join(", ")}]`,
  );
  lines.push(
    `  Guardian lane wins [${r.lanes.guardianLaneWinPct.join("%, ")}%] · neutral [${r.lanes.neutralLanePct.join("%, ")}%]`,
  );
  lines.push(
    `  Activity        ${r.activity.avgPlaysPerMatch} plays/match (G ${r.activity.avgPlaysBySide.guardian}, S ${r.activity.avgPlaysBySide.shadow}) · ${r.activity.avgEmptyTurnsBySide.guardian + r.activity.avgEmptyTurnsBySide.shadow} empty turns/match · ${r.activity.avgRemovalsPerMatch} removals · ${r.activity.avgTokensSummonedPerMatch} tokens · ${r.activity.avgMovesPerMatch} moves · ${r.activity.avgLocationTriggersPerMatch} location triggers · ${r.activity.avgEventsPerMatch} events`,
  );
  lines.push(
    `  Coverage        Echoes deployed ${r.cards.uniqueDeployed}/36 · Locations appeared ${r.locations.uniqueAppeared}/18 · replays checked ${r.determinism.replaysChecked} (mismatches ${r.determinism.mismatches})`,
  );
  const top = r.cards.usage.slice(0, 5);
  const bottom = [...r.cards.usage].reverse().slice(0, 5);
  lines.push(
    `  Top Echoes      ${top.map((c) => `${c.name} (${c.deployments})`).join(", ")}`,
  );
  lines.push(
    `  Least deployed  ${bottom.map((c) => `${c.name} (${c.deployments})`).join(", ")}`,
  );
  const locTop = r.locations.usage.slice(0, 6);
  lines.push(
    `  Locations       ${locTop.map((l) => `${l.name} ${l.appearances}/${l.triggers}`).join(", ")} (appearances/triggers)`,
  );
  return lines.join("\n");
}

/* ------------------------------------------------------------------ */
/* Main                                                                */
/* ------------------------------------------------------------------ */

function main(): void {
  const cli = parseArgs(process.argv.slice(2));
  const startedAt = Date.now();

  const suiteConfigs = [
    {
      name: "normal-mirror-starter",
      description: "Normal vs Normal, approved 12-card starter deck for both sides.",
      guardianPolicy: "normal" as BotPolicy,
      shadowPolicy: "normal" as BotPolicy,
      deckMode: "starter" as const,
      seedBase: cli.seed,
    },
    {
      name: "normal-vs-random-starter",
      description: "Normal vs Random, Normal side alternates each match, starter deck.",
      guardianPolicy: "normal" as BotPolicy,
      shadowPolicy: "random" as BotPolicy,
      deckMode: "starter" as const,
      seedBase: (cli.seed + 100_003) >>> 0,
      alternateNormalSide: true,
    },
    {
      name: "normal-mirror-varied-decks",
      description:
        "Normal vs Normal, seeded random legal 12-card decks per side each match (full pool coverage).",
      guardianPolicy: "normal" as BotPolicy,
      shadowPolicy: "normal" as BotPolicy,
      deckMode: "varied" as const,
      seedBase: (cli.seed + 200_003) >>> 0,
    },
  ];

  const suites: SuiteReport[] = [];
  for (const cfg of suiteConfigs) {
    if (cli.mirrorOnly && cfg.alternateNormalSide) continue;
    if (cfg.alternateNormalSide) {
      // Run half the matches with Normal as Guardian and half as Shadow.
      const half = Math.floor(cli.matches / 2);
      const rest = cli.matches - half;
      const a = runSuite(cfg.name, cfg.description, {
        matches: half,
        seedBase: cfg.seedBase,
        guardianPolicy: "normal",
        shadowPolicy: "random",
        deckMode: "starter",
        replayChecks: cli.replayChecks,
      }).report;
      const b = runSuite(cfg.name, cfg.description, {
        matches: rest,
        seedBase: (cfg.seedBase + 500_009) >>> 0,
        guardianPolicy: "random",
        shadowPolicy: "normal",
        deckMode: "starter",
        replayChecks: cli.replayChecks,
      }).report;
      // Combine: Normal-as-Guardian (a) + Normal-as-Shadow (b, mirrored).
      const combined = mergeNormalVsRandom(a, b, cli.matches, cli.seed);
      suites.push(combined);
    } else {
      suites.push(
        runSuite(cfg.name, cfg.description, {
          matches: cli.matches,
          seedBase: cfg.seedBase,
          guardianPolicy: cfg.guardianPolicy,
          shadowPolicy: cfg.shadowPolicy,
          deckMode: cfg.deckMode,
          replayChecks: cli.replayChecks,
        }).report,
      );
    }
  }

  const report = {
    generatedBy: "scripts/simulate.ts",
    deterministicOutcomes: true,
    engine: { contentVersion: CONTENT_VERSION, ruleVersion: RULE_VERSION },
    config: {
      matchesPerSuite: cli.matches,
      baseSeed: cli.seed,
      seedFormula: "seedBase + matchIndex * 7919 (mod 2^32)",
      replayChecks: cli.replayChecks,
    },
    totalMatches: suites.reduce((sum, suite) => sum + suite.matches, 0),
    suites,
  };

  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);

  if (cli.jsonOnly) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log("Tin Elaka — deterministic simulation report");
    console.log(
      `Engine content ${CONTENT_VERSION} · rules ${RULE_VERSION} · ${report.totalMatches} total matches in ${elapsed}s`,
    );
    console.log("");
    for (const suite of suites) {
      console.log(formatSuite(suite));
      console.log("");
    }
    console.log("Telemetry note: final location bonuses are included in final lane scores.");
    console.log("Simulation is bot-vs-bot only; human playtests are still required for confusion/UX data.");
  }

  if (cli.out) {
    const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
    const outPath = resolve(root, cli.out);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    if (!cli.jsonOnly) console.log(`\nJSON report written to ${cli.out}`);
  }

  // Non-zero exit if any match errored or determinism failed.
  const failed =
    suites.some((s) => s.errors > 0 || s.determinism.mismatches > 0) ||
    suites.some((s) => s.activity.avgTurnsPlayed !== 6);
  if (failed) {
    console.error("Simulation detected errors, replay mismatches, or matches not lasting 6 turns.");
    process.exit(1);
  }
}

/** Combine Normal-as-Guardian and Normal-as-Shadow runs into one Normal-vs-Random suite. */
function mergeNormalVsRandom(
  a: SuiteReport,
  b: SuiteReport,
  totalMatches: number,
  baseSeed: number,
): SuiteReport {
  const normalWins = a.outcomes.guardianWins + b.outcomes.shadowWins;
  const randomWins = a.outcomes.shadowWins + b.outcomes.guardianWins;
  const draws = a.outcomes.draws + b.outcomes.draws;
  const valid = Math.max(1, a.matches + b.matches);
  const decided = normalWins + randomWins;

  // Starter-deck usage and location usage are identical across the two halves; sum by ID
  // (ordering can differ between halves, so never merge by array index).
  const cardById = new Map(b.cards.usage.map((c) => [c.id, c]));
  const cardUsage = a.cards.usage.map((c) => {
    const other = cardById.get(c.id);
    const deployments = c.deployments + (other?.deployments ?? 0);
    return {
      ...c,
      deployments,
      matchesDeployedIn: c.matchesDeployedIn + (other?.matchesDeployedIn ?? 0),
      deploymentsPerMatch: round(deployments / valid, 3),
    };
  });
  const locationById = new Map(b.locations.usage.map((l) => [l.id, l]));
  const locationUsage = a.locations.usage.map((l) => {
    const other = locationById.get(l.id);
    const appearances = l.appearances + (other?.appearances ?? 0);
    const triggers = l.triggers + (other?.triggers ?? 0);
    return {
      ...l,
      appearances,
      triggers,
      triggerRate: appearances === 0 ? 0 : round(triggers / appearances, 3),
      preventions: l.preventions + (other?.preventions ?? 0),
    };
  });
  cardUsage.sort((x, y) => y.deployments - x.deployments || x.id.localeCompare(y.id));
  locationUsage.sort((x, y) => y.appearances - x.appearances || x.id.localeCompare(y.id));

  const sumLane = (
    key: "avgFinalScoreByLane" | "avgFinalHpByLane",
  ): { guardian: [number, number, number]; shadow: [number, number, number] } => {
    const w = a.matches / valid;
    const wb = b.matches / valid;
    const merge = (g: number, h: number): number => round(g * w + h * wb, 3);
    return {
      guardian: a.lanes[key].guardian.map((v, i) => merge(v, b.lanes[key].guardian[i] as number)) as [
        number,
        number,
        number,
      ],
      shadow: a.lanes[key].shadow.map((v, i) => merge(v, b.lanes[key].shadow[i] as number)) as [
        number,
        number,
        number,
      ],
    };
  };

  const claimDistribution: Record<string, number> = {};
  for (const half of [a, b]) {
    for (const [k, v] of Object.entries(half.lanes.claimDistribution)) {
      claimDistribution[k] = (claimDistribution[k] ?? 0) + v;
    }
  }

  return {
    name: a.name,
    description:
      "Normal vs Random, Normal side alternates each match (half as Guardian, half as Shadow), starter deck.",
    guardianPolicy: "normal",
    shadowPolicy: "random",
    deckMode: "starter",
    matches: totalMatches,
    seedBase: baseSeed,
    errors: a.errors + b.errors,
    outcomes: {
      guardianWins: a.outcomes.guardianWins + b.outcomes.guardianWins,
      shadowWins: a.outcomes.shadowWins + b.outcomes.shadowWins,
      draws,
      guardianWinRatePct: pct(a.outcomes.guardianWins + b.outcomes.guardianWins, valid),
      shadowWinRatePct: pct(a.outcomes.shadowWins + b.outcomes.shadowWins, valid),
      drawRatePct: pct(draws, valid),
    },
    matchup: {
      normalWins,
      randomWins,
      draws,
      normalWinRatePct: pct(normalWins, valid),
      normalWinRateExcludingDrawsPct: pct(normalWins, decided),
    },
    initiative: {
      guardianStarted: a.initiative.guardianStarted + b.initiative.guardianStarted,
      shadowStarted: a.initiative.shadowStarted + b.initiative.shadowStarted,
      starterWins: a.initiative.starterWins + b.initiative.starterWins,
      starterLosses: a.initiative.starterLosses + b.initiative.starterLosses,
      starterDraws: a.initiative.starterDraws + b.initiative.starterDraws,
      starterWinRatePct: pct(
        a.initiative.starterWins + b.initiative.starterWins,
        valid,
      ),
      starterWinRateExcludingDrawsPct: pct(
        a.initiative.starterWins + b.initiative.starterWins,
        a.initiative.starterWins + a.initiative.starterLosses + b.initiative.starterWins + b.initiative.starterLosses,
      ),
    },
    lanes: {
      claimDistribution: Object.fromEntries(
        Object.entries(claimDistribution).sort(([x], [y]) => x.localeCompare(y)),
      ),
      neutralLanes: a.lanes.neutralLanes + b.lanes.neutralLanes,
      avgClaimed: {
        guardian: round(
          (a.lanes.avgClaimed.guardian * a.matches + b.lanes.avgClaimed.guardian * b.matches) / valid,
          3,
        ),
        shadow: round(
          (a.lanes.avgClaimed.shadow * a.matches + b.lanes.avgClaimed.shadow * b.matches) / valid,
          3,
        ),
      },
      avgFinalScoreByLane: sumLane("avgFinalScoreByLane"),
      avgFinalHpByLane: sumLane("avgFinalHpByLane"),
      guardianLaneWinPct: a.lanes.guardianLaneWinPct.map((v, i) =>
        round((v * a.matches + (b.lanes.guardianLaneWinPct[i] as number) * b.matches) / valid, 2),
      ) as [number, number, number],
      neutralLanePct: a.lanes.neutralLanePct.map((v, i) =>
        round((v * a.matches + (b.lanes.neutralLanePct[i] as number) * b.matches) / valid, 2),
      ) as [number, number, number],
    },
    activity: {
      avgEventsPerMatch: round(
        (a.activity.avgEventsPerMatch * a.matches + b.activity.avgEventsPerMatch * b.matches) / valid,
        2,
      ),
      avgPlaysPerMatch: round(
        (a.activity.avgPlaysPerMatch * a.matches + b.activity.avgPlaysPerMatch * b.matches) / valid,
        2,
      ),
      avgPlaysBySide: {
        guardian: round(
          (a.activity.avgPlaysBySide.guardian * a.matches + b.activity.avgPlaysBySide.guardian * b.matches) / valid,
          2,
        ),
        shadow: round(
          (a.activity.avgPlaysBySide.shadow * a.matches + b.activity.avgPlaysBySide.shadow * b.matches) / valid,
          2,
        ),
      },
      avgEmptyTurnsBySide: {
        guardian: round(
          (a.activity.avgEmptyTurnsBySide.guardian * a.matches + b.activity.avgEmptyTurnsBySide.guardian * b.matches) / valid,
          2,
        ),
        shadow: round(
          (a.activity.avgEmptyTurnsBySide.shadow * a.matches + b.activity.avgEmptyTurnsBySide.shadow * b.matches) / valid,
          2,
        ),
      },
      avgPassTurns: round(
        (a.activity.avgPassTurns * a.matches + b.activity.avgPassTurns * b.matches) / valid,
        2,
      ),
      avgRemovalsPerMatch: round(
        (a.activity.avgRemovalsPerMatch * a.matches + b.activity.avgRemovalsPerMatch * b.matches) / valid,
        2,
      ),
      avgTokensSummonedPerMatch: round(
        (a.activity.avgTokensSummonedPerMatch * a.matches + b.activity.avgTokensSummonedPerMatch * b.matches) / valid,
        2,
      ),
      avgMovesPerMatch: round(
        (a.activity.avgMovesPerMatch * a.matches + b.activity.avgMovesPerMatch * b.matches) / valid,
        2,
      ),
      avgDamageEventsPerMatch: round(
        (a.activity.avgDamageEventsPerMatch * a.matches + b.activity.avgDamageEventsPerMatch * b.matches) / valid,
        2,
      ),
      avgHealEventsPerMatch: round(
        (a.activity.avgHealEventsPerMatch * a.matches + b.activity.avgHealEventsPerMatch * b.matches) / valid,
        2,
      ),
      avgCardsDrawnPerMatch: round(
        (a.activity.avgCardsDrawnPerMatch * a.matches + b.activity.avgCardsDrawnPerMatch * b.matches) / valid,
        2,
      ),
      avgAbilitiesTriggeredPerMatch: round(
        (a.activity.avgAbilitiesTriggeredPerMatch * a.matches + b.activity.avgAbilitiesTriggeredPerMatch * b.matches) /
          valid,
        2,
      ),
      avgLocationTriggersPerMatch: round(
        (a.activity.avgLocationTriggersPerMatch * a.matches + b.activity.avgLocationTriggersPerMatch * b.matches) /
          valid,
        2,
      ),
      avgTurnsPlayed: round(
        (a.activity.avgTurnsPlayed * a.matches + b.activity.avgTurnsPlayed * b.matches) / valid,
        2,
      ),
    },
    cards: {
      uniqueDeployed: cardUsage.filter((c) => c.deployments > 0).length,
      totalDeployments: cardUsage.reduce((s, c) => s + c.deployments, 0),
      neverDeployed: cardUsage.filter((c) => c.deployments === 0).map((c) => c.id),
      usage: cardUsage,
    },
    locations: {
      uniqueAppeared: locationUsage.filter((l) => l.appearances > 0).length,
      totalAppearances: locationUsage.reduce((s, l) => s + l.appearances, 0),
      neverAppeared: locationUsage.filter((l) => l.appearances === 0).map((l) => l.id),
      usage: locationUsage,
    },
    determinism: {
      replaysChecked: a.determinism.replaysChecked + b.determinism.replaysChecked,
      mismatches: a.determinism.mismatches + b.determinism.mismatches,
    },
  };
}

main();
