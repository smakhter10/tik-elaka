// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { combatSounds } from "../../src/audio/audioRouting";
import { V3_STARTER_DECKS, getV3CardDefinition } from "../../src/data/combatV3";
import { applyCommand } from "../../src/engine/gameEngine";
import { createMatch, getPlayerView } from "../../src/engine/gameState";
import type { CardInstance, LaneIndex, Side } from "../../src/engine/types";
import { newV3CombatState } from "../../src/engine/v3Rules";
import { abilityImpact } from "../../src/store/abilityPresentation";
import { frameDelay, resolveTurnPlayback, type CombatFrame } from "../../src/store/combatPlayback";
import { resetUiSchedulingForTests, useAppStore } from "../../src/store/useAppStore";
import { DEFAULT_PREFERENCES } from "../../src/services/preferences";
import { addUnit, commitBoth, type SidePlaySpec } from "../helpers";

const G = "GUARDIAN";
const S = "SHADOW";

function scene(turn = 4, locations: [string, string, string] = ["TE-L05", "TE-L03", "TE-L02"]) {
  const state = applyCommand(createMatch({
    rules: "V3", guardianDeck: [...V3_STARTER_DECKS[G]], shadowDeck: [...V3_STARTER_DECKS[S]],
    locationIds: locations, revealOrder: [0, 1, 2], initialInitiative: G,
  }, 52), { type: "START_MATCH" }).state;
  state.turn = turn;
  for (const lane of state.lanes) lane.location.revealed = true;
  const add = (side: Side, lane: LaneIndex, id: string, changes: Partial<CardInstance> = {}) => {
    const def = getV3CardDefinition(id, side)!;
    return addUnit(state, side, lane, id, {
      hp: def.hp, maxHp: def.hp, attack: def.attack, variantId: def.id, combat: newV3CombatState(), ...changes,
    });
  };
  function replay(guardian: SidePlaySpec[] = [], shadow: SidePlaySpec[] = []) {
    const queued = guardian.length || shadow.length ? commitBoth(state, guardian, shadow, { stopAfter: "placements" }).state :
      applyCommand(applyCommand(state, { type: "PASS", side: G }).state, { type: "PASS", side: S }).state;
    const animated = resolveTurnPlayback(queued, G, true);
    const skipped = resolveTurnPlayback(queued, G, false);
    expect(animated.state).toEqual(skipped.state);
    expect(animated.events).toEqual(skipped.events);
    return animated;
  }
  return { state, add, replay };
}

function unit(frame: CombatFrame | undefined, id: string) {
  return frame?.view.lanes.flatMap(({ units }) => [...units.GUARDIAN, ...units.SHADOW])
    .find((card) => card?.instanceId === id);
}

const at = (cardId: string, lane: LaneIndex = 0) => ({ cardId, lane });

describe("V3 event playback", () => {
  it("shortens normal V3 playback while preserving legacy timing and playback preferences", () => {
    const { state } = scene();
    const view = getPlayerView(state, G);
    const frame: CombatFrame = {
      view, events: [], ghosts: [], basicSpent: false, kind: "Basic combat", duration: 475,
      basic: { lane: 0, stage: "pools", pools: [] },
    };
    expect(frameDelay(frame, "normal", false, true)).toBe(190);
    expect(frameDelay(frame, "normal", true, true)).toBe(320);
    expect(frameDelay(frame, "slow", false, true)).toBe(950);
    expect(frameDelay(frame, "fast", false, true)).toBe(95);
    expect(frameDelay(frame, "instant", false, true)).toBe(0);
    expect(frameDelay({ ...frame, view: { ...view, rules: undefined } }, "normal", false, true)).toBe(475);
    expect(frame.duration).toBe(475);
  });

  it("shows Bonbibi's local shields until Jolbon breaks the shield it hits", () => {
    const { add, replay } = scene(4, ["TE-L14", "TE-L03", "TE-L02"]);
    const friend = add(G, 0, "TE-037", { hp: 6 });
    const distant = add(G, 1, "TE-027");
    add(S, 0, "TE-037", { hp: 8 });
    const { frames } = replay([at("TE-001")]);
    const reveal = frames.find((frame) => frame.spotlight?.focus.source.variantId === "TE-001:guardian");
    expect(reveal?.spotlight?.focus.impacts.filter((impact) => impact.effect === "heal")).toEqual([
      expect.objectContaining({ amount: 1, targets: [friend.instanceId] }),
    ]);
    const shields = frames.find((frame) => frame.events.some((event) => event.type === "SHIELD_CHANGED" && event.after === 1));
    expect(unit(shields, friend.instanceId)?.combat?.fullShield).toBe(true);
    expect(unit(shields, distant.instanceId)?.combat?.fullShield).toBeUndefined();
    expect(combatSounds(shields!, null, 0)).toEqual(["protection"]);
    const jolbon = frames.findIndex((frame) => frame.events.some((event) => event.v3?.prevention === "FULL_SHIELD" && !event.sourceId));
    expect(jolbon).toBeGreaterThan(0);
    expect(unit(frames[jolbon], friend.instanceId)?.combat?.fullShield).toBeUndefined();
    expect(frames[jolbon]?.events).toContainEqual(expect.objectContaining({
      type: "DAMAGE_PREVENTED", targetIds: [friend.instanceId], v3: expect.objectContaining({ prevention: "FULL_SHIELD" }),
    }));
  });

  it("groups Chhayaraj's direct hits before the basic strike and separates prevention from HP loss", () => {
    const { add, replay } = scene();
    const warded = add(G, 0, "TE-037");
    warded.combat!.ward = { amount: 2, expiresAtTurnEnd: 4 };
    const doomed = add(G, 0, "TE-027", { hp: 1 });
    const { frames } = replay([], [at("TE-002")]);
    const hit = frames.find((frame) => frame.kind === "Impact");
    expect(hit?.events.map(({ type, targetIds }) => [type, targetIds?.[0]])).toEqual([
      ["DAMAGE_PREVENTED", warded.instanceId], ["HP_CHANGED", doomed.instanceId],
    ]);
    expect(hit?.spotlight?.focus.impacts.map(({ effect, amount }) => [effect, amount]))
      .toEqual([["protect", 1], ["damage", 1]]);
    expect(unit(hit, warded.instanceId)?.combat?.ward).toBeUndefined();
    expect(unit(hit, doomed.instanceId)?.hp).toBe(0);
    expect(combatSounds(hit!, null, 0)).toEqual(["block", "damage"]);
    const death = frames.findIndex((frame) => frame.ghosts.some((card) => card.instanceId === doomed.instanceId));
    expect(death).toBeGreaterThan(frames.indexOf(hit!));
    expect(death).toBeLessThan(frames.findIndex((frame) => frame.basic?.stage === "strike"));
  });

  it("retains a whole basic batch, staging Ward, mutual deaths and the reaction in order", () => {
    const { add, replay } = scene();
    const g = add(G, 0, "TE-032", { hp: 1, deploymentTurn: 4 });
    const s = add(S, 0, "TE-027", { hp: 1, deploymentTurn: 4 });
    s.combat!.ward = { amount: 1, expiresAtTurnEnd: 4 };
    const right = add(S, 2, "TE-042", { hp: 4 });
    add(G, 2, "TE-027", { hp: 4, deploymentTurn: 4 });
    const { frames } = replay();
    const strikes = frames.filter((frame) => frame.basic?.stage === "strike");
    expect(strikes.map((f) => f.basic?.lane)).toEqual([0, 2]);
    expect(strikes[0]?.events).toHaveLength(2);
    expect(unit(strikes[0], s.instanceId)?.combat?.ward?.amount).toBe(1);
    expect(unit(strikes[0], right.instanceId)?.hp).toBe(4);
    const hit = frames.find((frame) => frame.basic?.stage === "impact");
    expect(unit(hit, s.instanceId)).toMatchObject({ hp: 0, combat: { ward: undefined } });
    expect(unit(hit, g.instanceId)?.hp).toBe(0);
    const ghost = frames.find((frame) => frame.basic?.stage === "destruction");
    expect(ghost?.ghosts.map(({ instanceId }) => instanceId).sort()).toEqual([g.instanceId, s.instanceId].sort());
    const reaction = frames.findIndex((frame) => frame.spotlight?.focus.reaction);
    expect(reaction).toBeGreaterThan(frames.findIndex((frame) => frame.basic?.lane === 2 && frame.basic.stage === "scores"));
  });

  it("keeps Full Shield on the card through the strike and clears it on impact", () => {
    const { add, replay } = scene();
    const defender = add(G, 0, "TE-027");
    defender.combat!.fullShield = true;
    add(S, 0, "TE-042", { deploymentTurn: 4 });
    const { frames } = replay();
    const strike = frames.find((frame) => frame.basic?.stage === "strike");
    const impact = frames.find((frame) => frame.basic?.stage === "impact");
    expect(unit(strike, defender.instanceId)?.combat?.fullShield).toBe(true);
    expect(impact?.events.some((event) => event.type === "SHIELD_CHANGED" && event.data?.action === "consumed")).toBe(true);
    expect(unit(impact, defender.instanceId)).toMatchObject({ hp: defender.hp, combat: { fullShield: undefined } });
  });

  it.each([[S, "TE-017", 3], [G, "TE-050", 1]] as const)(
    "marks %s %s's older ally through basic strike and clears readiness on impact", (side, id, attack) => {
      const { add, replay } = scene();
      const older = add(side, 0, "TE-027");
      add(side === G ? S : G, 0, "TE-037");
      const { frames } = replay(side === G ? [at(id)] : [], side === S ? [at(id)] : []);
      const reactivation = frames.find((frame) => frame.events.some((event) => event.type === "REACTIVATED"));
      expect(unit(reactivation, older.instanceId)).toMatchObject({ attack, combat: { reactivatedThisTurn: true } });
      expect(reactivation?.spotlight?.impacts).toContainEqual(expect.objectContaining({ effect: "reactivate", targets: [older.instanceId] }));
      const strike = frames.find((frame) => frame.basic?.stage === "strike");
      expect(unit(strike, older.instanceId)?.combat?.normalAttackUsedThisTurn).toBe(false);
      expect(strike?.events.some((event) => (event.data?.attackerIds as string[]).includes(older.instanceId))).toBe(true);
      expect(unit(frames.find((frame) => frame.basic?.stage === "impact"), older.instanceId)?.combat?.normalAttackUsedThisTurn).toBe(true);
    },
  );

  it("carries Shield and reactivation through Jamal's move from its old slot", () => {
    const { add, replay } = scene(6);
    const ally = add(G, 0, "TE-027", { hp: 1, maxHp: 4 });
    ally.combat!.fullShield = { expiresAtTurnEnd: 6 };
    const { frames } = replay([at("TE-050"), at("TE-038")]);
    const moved = frames.find((frame) => frame.events.some((event) => event.type === "CHARACTER_MOVED"));
    expect(moved?.events[0]?.data).toMatchObject({ from: 0, fromSlot: ally.slot, to: 1, toSlot: 0 });
    expect(unit(moved, ally.instanceId)).toMatchObject({
      lane: 1, combat: { reactivatedThisTurn: true, fullShield: { expiresAtTurnEnd: 6 } },
    });
  });

  it.each([false, true])("labels actual Life Drain healing with a real source anchor (immune: %s)", (immune) => {
    const { add, replay } = scene(4, [immune ? "TE-L09" : "TE-L05", "TE-L03", "TE-L02"]);
    const ally = add(S, 0, "TE-037", { hp: 5, maxHp: 6 });
    const enemy = add(G, 0, "TE-027", { hp: 2 });
    const { frames } = replay([], [at("TE-018")]);
    const healing = frames.flatMap(({ events }) => events).find(({ v3 }) => v3?.drainFrom);
    if (immune) {
      expect(healing).toBeUndefined();
    } else {
      expect(healing?.v3?.drainFrom).toMatchObject({ instanceId: enemy.instanceId, lane: 0, slot: enemy.slot, side: G });
      expect(abilityImpact(healing!)).toMatchObject({ effect: "drain", amount: 1, targets: [ally.instanceId] });
    }
  });

  it("presents reinforcement and eligible-attacker suppression as distinct changes", () => {
    const { add, replay } = scene();
    const ally = add(G, 0, "TE-027", { hp: 1, maxHp: 4 });
    const { frames } = replay([at("TE-051"), at("TE-032")], [at("TE-053")]);
    const reinforced = frames.find((frame) => frame.kind === "Max HP");
    expect(unit(reinforced, ally.instanceId)).toMatchObject({ hp: 2, maxHp: 5 });
    expect(abilityImpact(reinforced!.events[0]!)).toMatchObject({ effect: "hp", amount: 1 });
    const suppression = frames.flatMap(({ events }) => events).filter((event) =>
      event.data?.reason === "combat-bonus" && abilityImpact(event)?.effect === "debuff");
    expect(suppression).toHaveLength(2);
    expect(suppression.some((event) => event.targetIds?.includes(ally.instanceId))).toBe(false);
  });

  it("presents opposing draws as counts and discards their private identities", () => {
    const { replay } = scene();
    const { frames } = replay();
    const draw = frames.flatMap(({ events }) => events).find((event) => event.type === "CARD_DRAWN" && event.actor === S);
    expect(draw?.message).toBe("Opponent drew a card");
    expect(draw?.data).toBeUndefined();
    expect(draw?.v3).toBeUndefined();
  });

  it.each(["reduced", "fast", "skip"] as const)("settles turn-six protection with %s playback and clears it on rematch", (mode) => {
    vi.useFakeTimers();
    try {
      const { state, add } = scene(6);
      add(G, 0, "TE-037", { hp: 6 });
      add(S, 0, "TE-042");
      const queued = commitBoth(state, [at("TE-001")], [at("TE-002")], { stopAfter: "placements" }).state;
      const expected = resolveTurnPlayback(queued, G, false).state;
      useAppStore.setState({
        screen: "battle", rawState: queued, view: getPlayerView(queued, G), frame: null, log: [], conclusion: null,
        prefs: { ...DEFAULT_PREFERENCES, reducedMotion: mode === "reduced",
          playbackSpeed: mode === "fast" ? "fast" : DEFAULT_PREFERENCES.playbackSpeed },
      });
      useAppStore.getState()._resolveStep();
      if (mode === "skip") useAppStore.getState().skipResolution();
      vi.runAllTimers();
      expect(useAppStore.getState().rawState).toEqual(expected);
      expect(useAppStore.getState().screen).toBe("results");
      useAppStore.getState().rematch();
      expect(useAppStore.getState()).toMatchObject({ frame: null, conclusion: null, view: { rules: "V3", turn: 1 } });
    } finally {
      resetUiSchedulingForTests();
      vi.useRealTimers();
    }
  });
});
