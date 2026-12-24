import { describe, expect, it } from "vitest";
import { V3_STARTER_DECKS, getV3CardDefinition } from "../../src/data/combatV3";
import { chooseNormalPlan, V3_SEARCH_BUDGET } from "../../src/ai/normalBot";
import { chooseRandomPlan } from "../../src/ai/randomBot";
import { initialBotRng, runBotTurn } from "../../src/ai/simulate";
import { applyCommand } from "../../src/engine/gameEngine";
import { createMatch, getPlayerView } from "../../src/engine/gameState";
import { validatePlan } from "../../src/engine/validator";
import type { LaneIndex, MatchState, Side } from "../../src/engine/types";
import { newV3CombatState } from "../../src/engine/v3Rules";
import { addUnit, setHand } from "../helpers";

const G = "GUARDIAN";
const S = "SHADOW";
const limit = 1 + V3_SEARCH_BUDGET.singles + V3_SEARCH_BUDGET.combinations
  + V3_SEARCH_BUDGET.finalists * V3_SEARCH_BUDGET.responses;

function match(seed = 19) {
  return applyCommand(createMatch({
    rules: "V3", guardianDeck: [...V3_STARTER_DECKS[G]], shadowDeck: [...V3_STARTER_DECKS[S]],
    locationIds: ["TE-L05", "TE-L04", "TE-L08"], revealOrder: [0, 1, 2], initialInitiative: G,
  }, seed), { type: "START_MATCH" }).state;
}

function drawUp(state: MatchState, side: Side, ids: string[], turn: number) {
  state.turn = turn;
  state.players[side].energy = turn;
  return setHand(state, side, ids);
}

function unit(state: MatchState, side: Side, lane: LaneIndex, hp: number, maxHp = hp, id = "TE-027") {
  const printed = getV3CardDefinition(id, side)!;
  return addUnit(state, side, lane, id, {
    variantId: printed.id, hp, maxHp, attack: printed.attack, combat: newV3CombatState(),
  });
}

describe("V3 normal opponent", () => {
  it("is deterministic and cannot see private plans, draws, hidden locations or authoritative RNG", () => {
    const live = match();
    drawUp(live, S, ["TE-027", "TE-031", "TE-029"], 3);
    const [card] = drawUp(live, G, ["TE-027", "TE-039"], 3);
    const snapshot = structuredClone(live);
    const queued = applyCommand(live, { type: "QUEUE_PLAY", side: G, cardInstanceId: card!.instanceId, lane: 0 }).state;
    const locked = applyCommand(queued, { type: "LOCK_PLAN", side: G }).state;
    locked.players[G].hand.reverse();
    locked.players[G].deck.reverse();
    locked.lanes[2].location.definitionId = "TE-L09";
    locked.rngState = 999;
    const view = getPlayerView(live, S);
    const beforeView = structuredClone(view);
    expect(chooseNormalPlan(getPlayerView(locked, S), 5)).toEqual(chooseNormalPlan(view, 5));
    expect(chooseNormalPlan(view, 5)).toEqual(chooseNormalPlan(view, 5));
    expect(view).toEqual(beforeView);
    expect(live).toEqual(snapshot);
  });

  it("validates costs, capacity and faction, and can evaluate combinations within its cap", () => {
    const state = match();
    drawUp(state, G, ["TE-002", "TE-001", "TE-027", "TE-048", "TE-031"], 4);
    for (let i = 0; i < 4; i++) unit(state, G, 0, 2);
    const view = getPlayerView(state, G);
    const metrics = { simulations: 0 };
    const chosen = chooseNormalPlan(view, 11, metrics);
    expect(chosen.plays.length).toBeGreaterThan(1);
    expect(validatePlan(state, G, chosen.plays).ok).toBe(true);
    expect(validatePlan(state, G, chooseRandomPlan(view, 11).plays).ok).toBe(true);
    expect(chosen.plays.every(({ lane }) => lane !== 0)).toBe(true);
    expect(metrics.simulations).toBeLessThanOrEqual(limit);
  });

  it("spends its last turn on a second location instead of padding a large lead", () => {
    const state = match();
    const [card] = drawUp(state, G, ["TE-027"], 6);
    unit(state, G, 0, 8);
    unit(state, S, 2, 9);
    expect(chooseNormalPlan(getPlayerView(state, G)).plays).toEqual([{ cardInstanceId: card!.instanceId, lane: 1 }]);
  });

  it("uses Chhayaraj's entry damage and basic combat to turn a contested lane", () => {
    const state = match();
    const [leader] = drawUp(state, S, ["TE-002"], 6);
    unit(state, S, 0, 8);
    unit(state, S, 1, 2);
    unit(state, G, 1, 4);
    unit(state, G, 1, 4);
    unit(state, G, 2, 10);
    expect(chooseNormalPlan(getPlayerView(state, S)).plays).toEqual([{ cardInstanceId: leader!.instanceId, lane: 1 }]);
  });

  it("uses Bonbibi to protect injured allies from plausible opposing damage", () => {
    const state = match();
    const [leader] = drawUp(state, G, ["TE-001"], 6);
    drawUp(state, S, ["TE-040"], 6);
    unit(state, G, 0, 9);
    unit(state, S, 2, 10);
    unit(state, S, 1, 5);
    unit(state, G, 1, 2, 5);
    unit(state, G, 1, 2, 5);
    expect(chooseNormalPlan(getPlayerView(state, G)).plays).toEqual([{ cardInstanceId: leader!.instanceId, lane: 1 }]);
  });

  it("audits Bonbibi's legal singles without changing choice, search budget or public observations", () => {
    const state = match();
    const [bonbibi] = drawUp(state, G, ["TE-001", "TE-037", "TE-032", "TE-040", "TE-027"], 6);
    drawUp(state, S, ["TE-002", "TE-032"], 6);
    unit(state, G, 0, 5);
    unit(state, S, 1, 6);
    const view = getPlayerView(state, G);
    const before = structuredClone(view);
    const ordinary = { simulations: 0 };
    const audited = { simulations: 0 };
    const normalPlan = chooseNormalPlan(view, 4, ordinary);
    const traces: Array<Parameters<NonNullable<Parameters<typeof chooseNormalPlan>[3]>["report"]>[0]> = [];
    const auditedPlan = chooseNormalPlan(view, 4, audited, {
      inspectCardId: bonbibi!.instanceId, report: (trace) => traces.push(trace),
    });
    expect(auditedPlan).toEqual(normalPlan);
    expect(audited).toEqual(ordinary);
    expect(view).toEqual(before);
    expect(traces[0]?.inspected).toHaveLength(3);
    expect(traces[0]?.inspected.every((plan) => Number.isFinite(plan.score))).toBe(true);
    expect(traces[0]?.finalists).toHaveLength(6);
  });

  it.each<Side>([G, S])("preserves a plausible protection candidate when %s has final-turn initiative", (initiative) => {
    const state = match();
    state.initiative = initiative;
    const [bonbibi] = drawUp(state, G, ["TE-001", "TE-027", "TE-031", "TE-032", "TE-040"], 6);
    drawUp(state, S, ["TE-002", "TE-032"], 6);
    unit(state, G, 0, 8);
    unit(state, G, 1, 3, 4);
    unit(state, G, 1, 2, 4);
    unit(state, S, 1, 5);
    unit(state, S, 2, 10);
    type Trace = Parameters<NonNullable<NonNullable<Parameters<typeof chooseNormalPlan>[3]>["search"]>>[0];
    const traces: Trace[] = [];
    const plan = chooseNormalPlan(getPlayerView(state, G), 3, undefined, {
      inspectCardId: bonbibi!.instanceId, report: () => {}, search: (trace) => traces.push(trace),
    });
    expect(validatePlan(state, G, plan.plays).ok).toBe(true);
    expect(traces[0]?.legal.some((row) => row.shortlist === "under fire" &&
      row.plays[0]?.cardInstanceId === bonbibi?.instanceId && row.plays[0]?.lane === 1)).toBe(true);
    expect(traces[0]?.responses.some((reply) => reply.queue.length === 2)).toBe(true);
  });

  it("uses cheap plays across two open locations when no reply threatens a valuable formation", () => {
    const state = match();
    const [bonbibi] = drawUp(state, G, ["TE-001", "TE-027", "TE-031"], 6);
    drawUp(state, S, [], 6);
    unit(state, S, 2, 30);
    const plan = chooseNormalPlan(getPlayerView(state, G)).plays;
    expect(new Set(plan.map((play) => play.lane)).size).toBe(2);
    expect(plan.some((play) => play.cardInstanceId === bonbibi!.instanceId)).toBe(false);
  });

  it("chooses a local reactivation that swings a lane and avoids treating older Attack as active elsewhere", () => {
    const state = match();
    const [tahsaan] = drawUp(state, S, ["TE-017"], 6);
    unit(state, S, 0, 9);
    unit(state, S, 1, 1, 3, "TE-044");
    unit(state, G, 1, 9);
    unit(state, G, 2, 11);
    expect(chooseNormalPlan(getPlayerView(state, S)).plays).toEqual([{ cardInstanceId: tahsaan!.instanceId, lane: 1 }]);
  });

  it("can pass when further deployment cannot improve the final board", () => {
    const state = match();
    drawUp(state, G, ["TE-001"], 6);
    for (const lane of [0, 1, 2] as const) for (let i = 0; i < 4; i++) unit(state, G, lane, 2);
    expect(chooseNormalPlan(getPlayerView(state, G)).plays).toEqual([]);
  });

  it("completes a bounded six-turn smoke batch with legal, deterministic decisions and measures latency", () => {
    const times: number[] = [];
    let peakSimulations = 0;
    const replay = (seed: number) => {
      let state = match(seed);
      const events = [];
      let rng = initialBotRng(seed);
      for (let turn = 1; turn <= 6; turn++) {
        expect(state.turn).toBe(turn);
        for (const side of [G, S] as const) {
          const metrics = { simulations: 0 };
          const view = getPlayerView(state, side);
          const start = performance.now();
          const { plays } = chooseNormalPlan(view, rng[side], metrics);
          times.push(performance.now() - start);
          peakSimulations = Math.max(peakSimulations, metrics.simulations);
          expect(validatePlan(state, side, plays).ok).toBe(true);
          expect(metrics.simulations).toBeLessThanOrEqual(limit);
        }
        const outcome = runBotTurn(state, "normal", "normal", rng);
        expect(outcome.error).toBeUndefined();
        events.push(...outcome.events);
        state = outcome.state;
        rng = outcome.botRng;
      }
      expect(state.phase).toBe("FINISHED");
      expect(events.some((event) => event.type === "ABILITY_TRIGGERED")).toBe(true);
      return { state, events };
    };
    replay(7);
    replay(44);
    expect(replay(23)).toEqual(replay(23));
    times.sort((a, b) => a - b);
    const percentile = (p: number) => times[Math.ceil(times.length * p) - 1]!.toFixed(1);
    console.info(`V3 Normal, ${times.length} decisions: median ${percentile(0.5)} ms, p95 ${percentile(0.95)} ms, max ${percentile(1)} ms, peak ${peakSimulations}/${limit} simulations`);
  });
});
