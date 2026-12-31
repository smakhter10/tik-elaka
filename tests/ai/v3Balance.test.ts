import { describe, expect, it } from "vitest";
import { V3_CHARACTERS, V3_STARTER_DECKS } from "../../src/data/combatV3";
import { ALL_LOCATION_IDS } from "../../src/data/index";
import { makeScenarios, BATCHES, validateScenario } from "../../scripts/v3BalanceScenarios";
import { leaderDiagnostics } from "../../scripts/v3LeaderDiagnostics";
import { withExperiments } from "../../scripts/v3BalanceExperiments";
import { measureScenario } from "../../scripts/v3BalanceMatch";
import { runBatch } from "../../scripts/simulateV3";
import { classifyDeath, locationTransition } from "../../scripts/v3Telemetry";

describe("Combat V3 balance harness", () => {
  it("builds legal initiative pairs and covers all definitions and locations", () => {
    const cases = makeScenarios(890600, BATCHES);
    expect(cases).toHaveLength(1000);
    for (let i = 0; i < cases.length; i += 2) {
      const [a, b] = cases.slice(i, i + 2);
      expect(b).toEqual({ ...a, initiative: "SHADOW" });
      validateScenario(a!);
    }
    expect(cases.filter((scenario) => scenario.batch === "A").every((scenario) => scenario.decks === V3_STARTER_DECKS)).toBe(true);
    const diversity = cases.filter((scenario) => scenario.batch === "B");
    for (const def of V3_CHARACTERS) {
      expect(diversity.some((scenario) => scenario.decks[def.faction].includes(def.identityId))).toBe(true);
    }
    expect(new Set(cases.filter((scenario) => scenario.batch === "C").flatMap((scenario) => scenario.locations)))
      .toEqual(new Set(ALL_LOCATION_IDS));
    expect(cases.filter((scenario) => scenario.batch === "D").every((scenario) =>
      scenario.decks.GUARDIAN.includes("TE-001") && scenario.decks.SHADOW.includes("TE-002"))).toBe(true);
  });

  it("replays standard metrics identically from one seed", () => {
    const [scenario] = makeScenarios(890600, { A: 1, B: 0, C: 0, D: 0 });
    const a = measureScenario(scenario!);
    const b = measureScenario(scenario!);
    expect({ ...a, elapsedMs: 0, decisionTimes: [] }).toEqual({ ...b, elapsedMs: 0, decisionTimes: [] });
    expect(a.decisionTimes).toHaveLength(12);
    expect(Object.values(a.cards).reduce((sum, row) => sum + row.included, 0)).toBe(24);
    expect(Object.values(a.locations).reduce((sum, row) => sum + row.appeared, 0)).toBe(3);
    expect(a.tactics.GUARDIAN.locations + a.tactics.SHADOW.locations).toBeLessThanOrEqual(3);
  });

  it("distinguishes true location reversals from neutral transitions and unchanged leads", () => {
    expect(locationTransition(1, -1)).toBe("reversal");
    expect(locationTransition(-1, 1)).toBe("reversal");
    expect(locationTransition(0, 1)).toBe("neutralGain");
    expect(locationTransition(-1, 0)).toBe("neutralLoss");
    expect(locationTransition(1, 1)).toBe("unchanged");
    expect(locationTransition(0, 0)).toBe("unchanged");
  });

  it("distinguishes deaths before entry, after entry, in combat, from reactions, and during end-turn effects", () => {
    expect(classifyDeath(true, "entry", { cause: "damage" })).toBe("preEntryDeath");
    expect(classifyDeath(false, "entry", { cause: "damage" })).toBe("postEntryPreBasicDeath");
    expect(classifyDeath(false, "basic", { cause: "basic-combat" })).toBe("basicDeath");
    expect(classifyDeath(false, "basic", { cause: "overflow" }, true)).toBe("reactionDeath");
    expect(classifyDeath(false, "endTurn", { cause: "location" })).toBe("endTurnDeath");
  });

  it("records combat phases, actual ability effects and final location transitions in seeded engine replays", () => {
    const scenarios = makeScenarios(890600, { A: 52, B: 62, C: 0, D: 0 });
    const replay = (seed: number, initiative = "GUARDIAN", policy: "normal" | "random" = "normal") => {
      const scenario = scenarios.find((row) => row.seed === seed && row.initiative === initiative);
      if (!scenario) throw new Error(`Missing telemetry replay ${seed}/${initiative}`);
      return withExperiments([], () => measureScenario(scenario, policy));
    };
    const first = replay(890600);
    expect(first.cards["TE-039:guardian"]?.postEntryPreBasicDeath).toBe(1);
    expect(first.cards["TE-027:guardian"]).toMatchObject({ basicDeath: 1, basicDamageAllocated: 1 });
    expect(first.cards["TE-032:shadow"]?.directDamage).toBe(1);
    expect(Object.values(first.locations).map((row) => [row.turn6Reversals, row.turn6NeutralGains, row.turn6NeutralLosses]))
      .toEqual([[1, 0, 0], [1, 0, 0], [0, 0, 1]]);

    const ward = replay(890602);
    expect(ward.cards["TE-037:guardian"]?.wardConsumed).toBe(2);
    expect(Object.values(ward.locations).map((row) => row.turn6NeutralGains)).toEqual([0, 0, 1]);
    const support = replay(890603);
    expect(support.cards["TE-054:shadow"]?.healed).toBe(2);
    expect(replay(890606).cards["TE-017:shadow"]?.reactivatedDamageAllocated).toBe(1);
    expect(replay(890606).cards["TE-031:guardian"]).toMatchObject({ reactionDeath: 1, reinforced: 1 });
    expect(replay(990600).cards["TE-048:guardian"]?.preEntryDeath).toBe(1);
    expect(replay(890608, "SHADOW", "random").cards["TE-001:guardian"]).toMatchObject({
      activations: 1, noEffect: 0, fullShieldBlocks: 4,
    });
    expect(replay(990630).cards["TE-031:guardian"]?.endTurnDeath).toBe(1);
  });

  it("retains invalid attempts alongside completed match denominators", () => {
    const [scenario] = makeScenarios(1, { A: 1, B: 0, C: 0, D: 0 });
    const invalid = { ...scenario!, decks: { GUARDIAN: [], SHADOW: V3_STARTER_DECKS.SHADOW } };
    const result = runBatch([scenario!, invalid], () => {}, { seed: 1 });
    expect(result.total).toMatchObject({ attempted: 2, completed: 1 });
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0]?.scenario.seed).toBe(1);
    expect(result.total.rates.guardianAll.n).toBe(1);
  });

  it("isolates turn-six leader choices on two boards and both initiative orders", () => {
    const fixtures = leaderDiagnostics(890699);
    expect(fixtures).toHaveLength(48);
    const close = fixtures.filter((row) => row.board === "Close" && row.location === "TE-L05" && row.initiative === "GUARDIAN");
    expect(close.find((row) => !row.bonbibi && !row.chhayaraj)?.winner).toBe("SHADOW");
    expect(close.find((row) => row.bonbibi && !row.chhayaraj)?.winner).toBe("GUARDIAN");
    const both = close.find((row) => row.bonbibi && row.chhayaraj);
    expect(both).toMatchObject({ shielded: 3, chhayarajDirect: 0, chhayarajPrevented: 3 });
  });
});
