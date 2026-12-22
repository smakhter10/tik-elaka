import { describe, expect, it } from "vitest";
import { createMatch, getPlayerView } from "../../src/engine/gameState";
import { applyCommand } from "../../src/engine/gameEngine";
import { chooseRandomPlan } from "../../src/ai/randomBot";
import { chooseNormalPlan } from "../../src/ai/normalBot";
import { initialBotRng, lockBotPlan, runBotTurn, simulateMatch } from "../../src/ai/simulate";
import type { BotPolicy } from "../../src/ai/simulate";
import { STARTER_DECK, getCardDefinition } from "../../src/data/index";
import type { LaneIndex, MatchState, Side } from "../../src/engine/types";

function startedMatch(seed: number, locationIds?: [string, string, string]): MatchState {
  const match = createMatch(
    {
      guardianDeck: STARTER_DECK,
      shadowDeck: STARTER_DECK,
      locationIds,
      revealOrder: [0, 1, 2],
    },
    seed,
  );
  return applyCommand(match, { type: "START_MATCH" }).state;
}

describe("bot plans are legal and validated through the shared engine", () => {
  it("random and normal plans queue and lock without error across many turns and seeds", () => {
    const policies: BotPolicy[] = ["random", "normal"];
    for (const policy of policies) {
      for (let seed = 1; seed <= 12; seed++) {
        let state = startedMatch(seed * 13 + 5);
        let rng = initialBotRng(seed);
        const turns = 0;
        while (state.phase !== "FINISHED" && turns < 8) {
          for (const side of ["GUARDIAN", "SHADOW"] as Side[]) {
            const out = lockBotPlan(state, side, policy, rng[side]);
            expect(out.error, `${policy} ${side} seed ${seed} turn ${state.turn}`).toBeUndefined();
            rng = { ...rng, [side]: out.botRng[side] };
            state = out.state;
          }
          // Second side locking both should switch to RESOLVE.
          expect(state.phase).toBe("RESOLVE");
          break;
        }
      }
    }
  });

  it("never queues an unaffordable card, a duplicate card, or more cards than lane capacity", () => {
    for (const policy of ["random", "normal"] as BotPolicy[]) {
      for (let seed = 1; seed <= 40; seed++) {
        let state = startedMatch(seed * 29 + 3);
        let rng = initialBotRng(seed);
        let turns = 0;
        while (state.phase !== "FINISHED" && turns < 6) {
          for (const side of ["GUARDIAN", "SHADOW"] as Side[]) {
            const view = getPlayerView(state, side);
            const plan =
              policy === "random"
                ? chooseRandomPlan(view, rng[side])
                : chooseNormalPlan(view, rng[side]);
            rng = { ...rng, [side]: plan.rngState };
            const handIds = new Set(view.hand.map((h) => h.instanceId));
            const seen = new Set<string>();
            let spent = 0;
            const laneCount: [number, number, number] = [0, 0, 0];
            const capacity = ([0, 1, 2] as LaneIndex[]).map(
              (lane) => 4 - view.lanes[lane].units[side].filter((u) => u !== null).length,
            );
            for (const play of plan.plays) {
              expect(handIds.has(play.cardInstanceId)).toBe(true);
              expect(seen.has(play.cardInstanceId)).toBe(false);
              seen.add(play.cardInstanceId);
              expect([0, 1, 2]).toContain(play.lane);
              laneCount[play.lane] += 1;
              const handCard = view.hand.find((h) => h.instanceId === play.cardInstanceId)!;
              const def = getCardDefinition(handCard.definitionId)!;
              spent += def.energy;
            }
            expect(spent).toBeLessThanOrEqual(view.energy[side]);
            for (const lane of [0, 1, 2] as LaneIndex[]) {
              expect(laneCount[lane]).toBeLessThanOrEqual(capacity[lane]);
            }
          }
          const out = runBotTurn(state, policy, policy, rng);
          expect(out.error, `seed ${seed} turn ${state.turn}`).toBeUndefined();
          state = out.state;
          rng = out.botRng;
          turns++;
        }
        expect(state.phase).toBe("FINISHED");
        expect(turns).toBe(6);
      }
    }
  });

  it("passes cleanly when the hand has no affordable cards", () => {
    const state = startedMatch(9);
    // Give Guardian a hand of only 6-cost cards on turn 1 (1 Energy).
    state.players.GUARDIAN.hand = [{ instanceId: "h1", definitionId: "TE-037" }];
    state.players.GUARDIAN.energy = 1;
    for (const policy of ["random", "normal"] as BotPolicy[]) {
      const out = lockBotPlan(state, "GUARDIAN", policy, 12345);
      expect(out.error).toBeUndefined();
      expect(out.state.players.GUARDIAN.pending).toHaveLength(0);
      expect(out.state.players.GUARDIAN.locked).toBe(true);
    }
  });
});

describe("bot determinism and hidden information", () => {
  it("produces the same plan for the same view and rng state, and varies with rng state", () => {
    const state = startedMatch(21);
    const view = getPlayerView(state, "GUARDIAN");
    for (const chooser of [chooseRandomPlan, chooseNormalPlan]) {
      const a = chooser(view, 777);
      const b = chooser(view, 777);
      expect(a).toEqual(b);
    }
    // Random bot explores different choices with different rng states.
    const seen = new Set<string>();
    for (let r = 1; r <= 30; r++) {
      const plan = chooseRandomPlan(view, r * 7919);
      seen.add(JSON.stringify(plan.plays));
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  it("ignores hidden opponent and location information (plans identical for identical views)", () => {
    const state = startedMatch(33, ["TE-L11", "TE-L15", "TE-L04"]);
    const view = getPlayerView(state, "GUARDIAN");

    // Mutate the raw state's hidden data (opponent hand/deck, unrevealed locations).
    const tampered = structuredClone(state);
    // Same hand count (public), different identities/instance ids (private).
    tampered.players.SHADOW.hand = tampered.players.SHADOW.hand.map((h, i) => ({
      instanceId: `hidden-${i}`,
      definitionId: i % 2 === 0 ? "TE-037" : "TE-043",
    }));
    tampered.players.SHADOW.deck = [...tampered.players.SHADOW.deck].reverse();
    tampered.lanes[1].location.definitionId = "TE-L14";
    tampered.lanes[2].location.definitionId = "TE-L18";

    const tamperedView = getPlayerView(tampered, "GUARDIAN");
    expect(JSON.stringify(tamperedView)).toBe(JSON.stringify(view));

    for (const chooser of [chooseRandomPlan, chooseNormalPlan]) {
      expect(chooser(tamperedView, 4242)).toEqual(chooser(view, 4242));
    }
  });

  it("opponent plan lock is not visible in the player view", () => {
    const state = startedMatch(44);
    const out = lockBotPlan(state, "SHADOW", "normal", 999);
    expect(out.error).toBeUndefined();
    const guardianView = getPlayerView(out.state, "GUARDIAN");
    const shadowView = getPlayerView(out.state, "SHADOW");
    expect(guardianView.locked.SHADOW).toBe(true);
    // Only the public count of committed plays is visible, never their identities.
    expect(guardianView.pendingCount.SHADOW).toBe(out.state.players.SHADOW.pending.length);
    expect(guardianView.ownQueue).toHaveLength(0);
    for (const pending of out.state.players.SHADOW.pending) {
      expect(JSON.stringify(guardianView)).not.toContain(pending.cardInstanceId);
    }
    // Shadow's own view sees its own pending count.
    expect(shadowView.pendingCount.SHADOW).toBe(out.state.players.SHADOW.pending.length);
    expect(shadowView.pendingCount.SHADOW).toBeGreaterThan(0);
  });
});

describe("normal bot strength and simulation determinism", () => {
  it("same seed and policies reproduce the identical final state and event log", () => {
    const a = simulateMatch(2024, { guardianPolicy: "normal", shadowPolicy: "random" });
    const b = simulateMatch(2024, { guardianPolicy: "normal", shadowPolicy: "random" });
    expect(a.error).toBeUndefined();
    expect(a.finalState).toEqual(b.finalState);
    expect(a.events).toEqual(b.events);
    expect(a.turnsPlayed).toBe(6);
    expect(a.finalState.phase).toBe("FINISHED");
    expect(a.finalState.result).not.toBeNull();
  });

  it("Normal beats Random significantly over a batch of seeded matches from both sides", () => {
    const seeds = Array.from({ length: 60 }, (_, i) => 1000 + i * 37);
    let normalWins = 0;
    let randomWins = 0;
    let draws = 0;
    for (const seed of seeds) {
      for (const normalSide of ["GUARDIAN", "SHADOW"] as Side[]) {
        const res = simulateMatch(seed, {
          guardianPolicy: normalSide === "GUARDIAN" ? "normal" : "random",
          shadowPolicy: normalSide === "SHADOW" ? "normal" : "random",
        });
        expect(res.error).toBeUndefined();
        const winner = res.finalState.result!.winner;
        if (winner === "DRAW") draws++;
        else if (winner === normalSide) normalWins++;
        else randomWins++;
      }
    }
    const total = normalWins + randomWins + draws;
    expect(total).toBe(120);
    console.log(`Normal vs Random: normal=${normalWins} random=${randomWins} draws=${draws}`);
    expect(normalWins).toBeGreaterThan(randomWins);
    expect(normalWins / (normalWins + randomWins)).toBeGreaterThan(0.6);
  });
});
