// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { addUnit, baseState, setHand } from "../helpers";
import { applyCommand } from "../../src/engine/gameEngine";
import { getPlayerView } from "../../src/engine/gameState";
import { resolveTurnPlayback } from "../../src/store/combatPlayback";
import { resetUiSchedulingForTests, useAppStore } from "../../src/store/useAppStore";
import { DEFAULT_PREFERENCES, defaultDecks, type PlaybackSpeed } from "../../src/services/preferences";

function duel() {
  const state = baseState();
  state.phase = "RESOLVE";
  state.players.GUARDIAN.locked = true;
  state.players.SHADOW.locked = true;
  for (const side of ["GUARDIAN", "SHADOW"] as const) {
    addUnit(state, side, 0, "TE-027", { attack: 2, hp: 1, deploymentTurn: state.turn });
  }
  return state;
}

afterEach(() => {
  resetUiSchedulingForTests();
  vi.useRealTimers();
});

describe("Combat V2 presentation", () => {
  it("shows both pools, both impacts at zero HP, then destruction ghosts", () => {
    const state = duel();
    const animated = resolveTurnPlayback(state, "GUARDIAN", true);
    const instant = resolveTurnPlayback(state, "GUARDIAN", false);
    expect(animated.state).toEqual(instant.state);
    expect(animated.events).toEqual(instant.events);
    expect(animated.logContexts).toEqual(instant.logContexts);
    const pool = animated.frames.findIndex((frame) => frame.basic?.stage === "strike");
    const impact = animated.frames.findIndex((frame) => frame.basic?.stage === "impact");
    const removed = animated.frames.findIndex((frame) => frame.basic?.stage === "destruction");
    expect(animated.frames[pool]?.events.map((e) => e.actor)).toEqual(["GUARDIAN", "SHADOW"]);
    expect(pool).toBeLessThan(impact);
    expect(impact).toBeLessThan(removed);
    const lane = animated.frames[impact]!.view.lanes[0];
    expect(lane.units.GUARDIAN[0]?.hp).toBe(0);
    expect(lane.units.SHADOW[0]?.hp).toBe(0);
    expect(lane.scores).toEqual({ GUARDIAN: 1, SHADOW: 1 });
    expect(animated.frames.find((frame) => frame.basic?.stage === "scores")?.view.lanes[0].scores)
      .toEqual({ GUARDIAN: 0, SHADOW: 0 });
    const impacts = animated.frames[impact]!.events;
    expect(impacts.map((event) => animated.logContexts.get(event.id)?.targetOwners?.[0]).sort())
      .toEqual(["GUARDIAN", "SHADOW"]);
    expect(animated.frames[removed]?.ghosts).toHaveLength(2);
    expect(animated.state.removed).toHaveLength(2);
    expect(animated.frames.flatMap((f) => f.events).some((e) => e.privateTo === "SHADOW")).toBe(false);
  });

  it("presents physical lanes in order, staggers canonical overflow, and leaves empty pools quiet", () => {
    const state = baseState({
      locations: ["TE-L08", "TE-L09", "TE-L15"], revealOrder: [2, 1, 0], revealAll: true, initiative: "SHADOW",
    });
    state.phase = "RESOLVE";
    for (const side of ["GUARDIAN", "SHADOW"] as const) state.players[side].locked = true;
    addUnit(state, "GUARDIAN", 0, "TE-027", { attack: 7, hp: 3, deploymentTurn: 1 });
    const oldest = addUnit(state, "SHADOW", 0, "TE-027", { hp: 2 });
    const next = addUnit(state, "SHADOW", 0, "TE-027", { hp: 2 });
    addUnit(state, "SHADOW", 0, "TE-027", { hp: 6, maxHp: 6 });
    addUnit(state, "SHADOW", 1, "TE-027", { attack: 4, deploymentTurn: 1 });
    addUnit(state, "GUARDIAN", 1, "TE-027", { hp: 3 });
    addUnit(state, "GUARDIAN", 2, "TE-027", { attack: 4, deploymentTurn: 1 });
    const result = resolveTurnPlayback(state, "GUARDIAN", true);
    const instant = resolveTurnPlayback(state, "GUARDIAN", false);
    expect(result.state).toEqual(instant.state);
    expect(result.events).toEqual(instant.events);
    const strikes = result.frames.filter((frame) => frame.basic?.stage === "strike");
    expect(strikes.map((frame) => [frame.basic?.lane, frame.events.map((event) => event.actor)]))
      .toEqual([[0, ["GUARDIAN"]], [1, ["SHADOW"]]]);
    const impacts = result.frames.filter((frame) => frame.basic?.stage === "impact");
    expect(impacts.flatMap((frame) => frame.events.filter((event) => event.type === "HP_CHANGED"))
      .slice(0, 2).map((event) => event.targetIds?.[0])).toEqual([oldest.instanceId, next.instanceId]);
    expect(impacts[0]?.events).toContainEqual(expect.objectContaining({ type: "DAMAGE_PREVENTED", before: 7, after: 5 }));
    expect(impacts.at(-1)?.events).toEqual([expect.objectContaining({ type: "DAMAGE_PREVENTED", before: 4, after: 0 })]);
    expect(strikes[0]?.view.lanes[1].scores.GUARDIAN).toBe(3);
    expect(result.frames.find((frame) => frame.basic?.stage === "scores")?.view.lanes[0].scores)
      .toEqual({ GUARDIAN: 3, SHADOW: 5 });
  });

  it("queues reactions after every basic lane and announces only a changed lead", () => {
    const state = duel();
    const guardian = state.lanes[0].units.GUARDIAN[0]!;
    guardian.hp = 4;
    guardian.maxHp = 4;
    state.lanes[0].units.SHADOW[0] = null;
    addUnit(state, "SHADOW", 0, "TE-042", { hp: 6, maxHp: 6 });
    addUnit(state, "GUARDIAN", 2, "TE-027", { hp: 2, attack: 3, deploymentTurn: 1 });
    addUnit(state, "SHADOW", 2, "TE-027", { hp: 3, attack: 2, deploymentTurn: 1 });
    const result = resolveTurnPlayback(state, "GUARDIAN", true);
    const lastBasic = result.frames.findIndex((frame) => frame.basic?.lane === 2 && frame.basic.stage === "scores");
    const reaction = result.frames.findIndex((frame) => frame.spotlight?.focus.reaction);
    expect(reaction).toBeGreaterThan(lastBasic);
    expect(result.frames[lastBasic]?.basic).toMatchObject({ lane: 2, stage: "scores" });
    expect(result.frames[lastBasic]?.controlChanges).toEqual([2]);
    expect(result.frames.find((frame) => frame.basic?.lane === 0 && frame.basic.stage === "scores")?.controlChanges)
      .toEqual([0]);
    expect(result.state).toEqual(resolveTurnPlayback(state, "GUARDIAN", false).state);
  });

  it("settles the final board, advances the conclusion once, and clears it on rematch", () => {
    vi.useFakeTimers();
    const state = duel();
    state.turn = 6;
    useAppStore.setState({
      screen: "battle", rawState: state, view: getPlayerView(state, "GUARDIAN"),
      prefs: { ...DEFAULT_PREFERENCES, playbackSpeed: "normal" }, log: [], frame: null, conclusion: null,
    });
    let navigations = 0;
    const unsubscribe = useAppStore.subscribe((current, previous) => {
      if (current.screen === "results" && previous.screen !== "results") navigations++;
    });
    try {
      useAppStore.getState()._resolveStep();
      expect(useAppStore.getState().conclusion).toBeNull();
      for (let i = 0; i < 10 && !useAppStore.getState().conclusion; i++) vi.advanceTimersToNextTimer();
      expect(useAppStore.getState().conclusion?.stage).toBe("settle");
      expect(useAppStore.getState().view?.phase).toBe("FINISHED");
      vi.advanceTimersToNextTimer();
      expect(useAppStore.getState().conclusion?.stage).toBe("announcement");
      vi.runAllTimers();
      expect(navigations).toBe(1);
      expect(useAppStore.getState().conclusion).toBeNull();
      useAppStore.getState().rematch();
      useAppStore.getState().concede();
      expect(useAppStore.getState().conclusion?.stage).toBe("settle");
      useAppStore.getState().rematch();
      vi.runAllTimers();
      expect(useAppStore.getState().view?.phase).toBe("PLAN");
      expect(navigations).toBe(1);
      useAppStore.getState().concede();
      useAppStore.getState().goTo("home");
      vi.runAllTimers();
      expect(useAppStore.getState()).toMatchObject({ screen: "home", conclusion: null, matchSeed: null });
      expect(navigations).toBe(1);
      useAppStore.getState().startMatch();
      useAppStore.getState().setPlaybackSpeed("instant");
      useAppStore.getState().concede();
      expect(useAppStore.getState().screen).toBe("results");
      expect(useAppStore.getState().conclusion).toBeNull();
      expect(navigations).toBe(2);
    } finally {
      unsubscribe();
    }
  });

  it.each(["slow", "normal", "fast", "instant", "skip"] as const)(
    "settles to the same authoritative state with %s playback", (mode) => {
      vi.useFakeTimers();
      const state = duel();
      useAppStore.setState({
        screen: "battle", rawState: state, view: getPlayerView(state, "GUARDIAN"),
        prefs: { ...DEFAULT_PREFERENCES, playbackSpeed: mode === "skip" ? "normal" : mode as PlaybackSpeed },
        log: [], frame: null,
      });
      useAppStore.getState()._resolveStep();
      if (mode === "skip") useAppStore.getState().skipResolution();
      vi.runAllTimers();
      const actual = useAppStore.getState();
      expect(actual.rawState).toEqual(resolveTurnPlayback(state, "GUARDIAN", false).state);
      expect(actual.view).toEqual(getPlayerView(actual.rawState!, "GUARDIAN"));
      expect(actual.frame).toBeNull();
      expect(actual.log.filter((e) => e.type === "ATTACK_POOL")).toHaveLength(2);
      expect(new Set(actual.log.map((e) => e.id)).size).toBe(actual.log.length);
    },
  );

  it("cancels old presentation when rematching", () => {
    vi.useFakeTimers();
    const state = duel();
    useAppStore.setState({
      screen: "battle", rawState: state, view: getPlayerView(state, "GUARDIAN"),
      prefs: DEFAULT_PREFERENCES, decks: defaultDecks(), log: [], frame: null,
    });
    useAppStore.getState()._resolveStep();
    expect(useAppStore.getState().frame).not.toBeNull();
    useAppStore.getState().rematch();
    vi.runAllTimers();
    expect(useAppStore.getState().frame).toBeNull();
    expect(useAppStore.getState().view?.phase).toBe("PLAN");
    expect(useAppStore.getState().log.some((e) => e.type === "ATTACK_POOL")).toBe(false);
  });

  it.each(["pools", "strike", "impact", "destruction"] as const)(
    "skips from %s without dropping or duplicating combat log entries", (stage) => {
      vi.useFakeTimers();
      const state = duel();
      const expected = resolveTurnPlayback(state, "GUARDIAN", false);
      useAppStore.setState({
        screen: "battle", rawState: state, view: getPlayerView(state, "GUARDIAN"),
        prefs: DEFAULT_PREFERENCES, log: [], frame: null, conclusion: null,
      });
      for (let i = 0; i < 12 && useAppStore.getState().frame?.basic?.stage !== stage; i++) {
        useAppStore.getState()._resolveStep();
      }
      expect(useAppStore.getState().frame?.basic?.stage).toBe(stage);
      useAppStore.getState().skipResolution();
      vi.runAllTimers();
      const after = useAppStore.getState();
      expect(after.rawState).toEqual(expected.state);
      expect(after.frame).toBeNull();
      expect(after.log.map(({ id }) => id)).toEqual(expected.events
        .filter((event) => event.type !== "PLAN_CHANGED" && event.privateTo !== "SHADOW").map(({ id }) => id));
    },
  );

  it("skips a deployment and safely resumes the settled turn from the main menu", () => {
    vi.useFakeTimers();
    const initial = baseState();
    const [card] = setHand(initial, "GUARDIAN", ["TE-027"]);
    const queued = applyCommand(initial, { type: "QUEUE_PLAY", side: "GUARDIAN", cardInstanceId: card!.instanceId, lane: 0 });
    expect(queued.error).toBeUndefined();
    const locked = applyCommand(queued.state, { type: "LOCK_PLAN", side: "GUARDIAN" });
    const state = applyCommand(locked.state, { type: "PASS", side: "SHADOW" }).state;
    const expected = resolveTurnPlayback(state, "GUARDIAN", false).state;
    useAppStore.setState({
      screen: "battle", rawState: state, view: getPlayerView(state, "GUARDIAN"),
      prefs: DEFAULT_PREFERENCES, log: [], frame: null, conclusion: null,
    });
    useAppStore.getState()._resolveStep();
    expect(useAppStore.getState().frame?.kind).toBe("Deployment");
    useAppStore.getState().goTo("home");
    vi.runAllTimers();
    expect(useAppStore.getState()).toMatchObject({ screen: "home", rawState: expected, frame: null });
    useAppStore.getState().goTo("battle");
    expect(useAppStore.getState()).toMatchObject({ screen: "battle", rawState: expected, frame: null });
  });

  it("expires a modified Attack before the next planning phase", () => {
    const state = duel();
    state.lanes[0].units.SHADOW[0] = null;
    state.lanes[0].units.GUARDIAN[0]!.attack = 7;
    const resolved = resolveTurnPlayback(state, "GUARDIAN", true);
    expect(resolved.events.find((e) => e.type === "ATTACK_POOL")?.data?.amount).toBe(7);
    expect(resolved.state.lanes[0].units.GUARDIAN[0]?.attack).toBe(1);
  });
});
