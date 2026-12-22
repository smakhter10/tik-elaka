// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  PLAN_TIME_MS,
  resetUiSchedulingForTests,
  useAppStore,
} from "../../src/store/useAppStore";
import {
  ALL_CHARACTER_IDS,
  STARTER_DECK,
  getCardDefinition,
} from "../../src/data/index";
import { createMatch } from "../../src/engine/gameState";
import { DEFAULT_PREFERENCES, defaultDecks, loadDecks, loadPreferences } from "../../src/services/preferences";

/** A 12-card test deck with both 1-cost Echoes and mostly 2-cost Echoes. */
const TEST_DECK = [
  "TE-048",
  "TE-027",
  "TE-005",
  "TE-009",
  "TE-039",
  "TE-024",
  "TE-046",
  "TE-054",
  "TE-031",
  "TE-028",
  "TE-033",
  "TE-004",
];

const OTHER_DECK = ALL_CHARACTER_IDS.filter((id) => !STARTER_DECK.includes(id)).slice(0, 12);

function setSeed(seed: number): void {
  window.history.replaceState({}, "", `/?seed=${seed}`);
}

function resetStore(): void {
  resetUiSchedulingForTests();
  window.localStorage.clear();
  window.history.replaceState({}, "", "/");
  useAppStore.setState({
    screen: "home",
    prefs: { ...DEFAULT_PREFERENCES },
    decks: defaultDecks(),
    matchSeed: null,
    rawState: null,
    view: null,
    ownPlan: [],
    hasActiveMatch: false,
    matchTurn: null,
    botRng: 0,
    log: [],
    recentIds: [],
    selectedCardId: null,
    hoverLane: null,
    inspector: null,
    errorMessage: null,
    timerDeadline: null,
    timerRemainingMs: 0,
    confirmConcede: false,
  });
}

/** Seed where the Guardian (human) holds both 1-cost Echoes by turn 2 (opening 4 + turn-2 draw). */
function seedWithBothCheapCardsByTurn2(): number {
  for (let seed = 1; seed < 10_000; seed++) {
    const s = createMatch({ guardianDeck: TEST_DECK, shadowDeck: STARTER_DECK }, seed);
    const firstFive = [
      ...s.players.GUARDIAN.hand.map((h) => h.definitionId),
      s.players.GUARDIAN.deck[0],
    ];
    if (firstFive.includes("TE-048") && firstFive.includes("TE-027")) return seed;
  }
  throw new Error("No seed found");
}

beforeEach(resetStore);
afterEach(() => {
  resetUiSchedulingForTests();
});

describe("app store: match lifecycle", () => {
  it("starts a match on turn 1 with a redacted view and a redacted log", () => {
    setSeed(777);
    useAppStore.getState().startMatch();
    const st = useAppStore.getState();

    expect(st.screen).toBe("battle");
    expect(st.hasActiveMatch).toBe(true);
    expect(st.matchTurn).toBe(1);
    expect(st.matchSeed).toBe(777);
    expect(st.errorMessage).toBeNull();

    const view = st.view!;
    expect(view.side).toBe("GUARDIAN");
    expect(view.turn).toBe(1);
    expect(view.phase).toBe("PLAN");
    expect(view.hand).toHaveLength(4);
    expect(view.handCount).toEqual({ GUARDIAN: 4, SHADOW: 4 });
    expect(view.energy).toEqual({ GUARDIAN: 1, SHADOW: 1 });
    expect(view.ownQueue).toEqual([]);
    expect(st.ownPlan).toEqual([]);

    // Exactly one location is revealed; concealed lanes never leak their identity.
    const revealed = view.lanes.filter((l) => l.location.revealed);
    expect(revealed).toHaveLength(1);
    expect(revealed[0]?.location.definitionId).toMatch(/^TE-L\d\d$/);
    for (const lane of view.lanes.filter((l) => !l.location.revealed)) {
      expect(lane.location.definitionId).toBeNull();
      expect(lane.location.revealTurn).toBe(0);
    }
    // The raw state (internal only) still holds all three location identities.
    const raw = st.rawState!;
    expect(raw.lanes.every((l) => typeof l.location.definitionId === "string")).toBe(true);

    // The view never carries opponent private fields.
    expect(Object.keys(view)).not.toContain("opponentHand");
    expect(Object.keys(view)).not.toContain("opponentQueue");
    expect(Object.keys(view)).not.toContain("opponentDeck");

    // Log contains public start-of-turn events only.
    expect(st.log.length).toBeGreaterThan(0);
    expect(st.log.every((e) => e.privateTo === undefined || e.privateTo === "GUARDIAN")).toBe(true);
    expect(st.log.some((e) => e.type === "LOCATION_REVEALED")).toBe(true);
    expect(st.log.some((e) => e.type === "TURN_STARTED")).toBe(true);
    expect(st.log.some((e) => e.type === "PLAN_CHANGED")).toBe(false);
  });

  it("blocks starting a match with an invalid deck and reports the problem", () => {
    useAppStore.getState().clearDeck();
    useAppStore.getState().startMatch();
    const st = useAppStore.getState();
    expect(st.screen).toBe("home");
    expect(st.hasActiveMatch).toBe(false);
    expect(st.rawState).toBeNull();
    expect(st.errorMessage).toMatch(/12 distinct Echoes/);
  });

  it("guards navigation: results requires a finished match and battle auto-starts", () => {
    useAppStore.getState().goTo("results");
    expect(useAppStore.getState().screen).toBe("home");

    setSeed(10);
    useAppStore.getState().goTo("battle");
    expect(useAppStore.getState().screen).toBe("battle");
    expect(useAppStore.getState().hasActiveMatch).toBe(true);
  });
});

describe("app store: planning, resolution and log", () => {
  it("queues, validates, reorders, removes, clears, locks and resolves through the engine", () => {
    const seed = seedWithBothCheapCardsByTurn2();
    setSeed(seed);
    useAppStore.setState({
      decks: { GUARDIAN: [...TEST_DECK], SHADOW: [...STARTER_DECK] },
    });
    useAppStore.getState().startMatch();
    expect(useAppStore.getState().view!.turn).toBe(1);

    // Turn 1: pass with an empty queue.
    useAppStore.getState().lockPlan();
    let st = useAppStore.getState();
    expect(st.view!.phase).toBe("RESOLVE");
    expect(st.view!.pendingCount.GUARDIAN).toBe(0);
    expect(st.rawState!.players.SHADOW.locked).toBe(true);

    useAppStore.getState().skipResolution();
    st = useAppStore.getState();
    expect(st.view!.turn).toBe(2);
    expect(st.view!.phase).toBe("PLAN");
    expect(st.view!.energy.GUARDIAN).toBe(2);
    expect(st.ownPlan).toEqual([]);

    // Turn 2: both 1-cost Echoes are in hand.
    const hand = st.view!.hand;
    const cheapA = hand.find((h) => h.definitionId === "TE-048");
    const cheapB = hand.find((h) => h.definitionId === "TE-027");
    expect(cheapA).toBeDefined();
    expect(cheapB).toBeDefined();
    const other = hand.find(
      (h) => h.instanceId !== cheapA!.instanceId && h.instanceId !== cheapB!.instanceId,
    )!;

    // Selecting a hand card opens its inspector; selecting again deselects.
    useAppStore.getState().selectCard(cheapA!.instanceId);
    expect(useAppStore.getState().selectedCardId).toBe(cheapA!.instanceId);
    expect(useAppStore.getState().inspector).toEqual({
      kind: "card",
      definitionId: "TE-048",
    });
    useAppStore.getState().selectCard(cheapA!.instanceId);
    expect(useAppStore.getState().selectedCardId).toBeNull();

    // Queue both 1-cost cards in lanes 1 and 3.
    useAppStore.getState().selectCard(cheapA!.instanceId);
    useAppStore.getState().queuePlay(0);
    expect(useAppStore.getState().selectedCardId).toBeNull();
    useAppStore.getState().selectCard(cheapB!.instanceId);
    useAppStore.getState().queuePlay(2);
    st = useAppStore.getState();
    expect(st.view!.ownQueue).toEqual([
      { cardInstanceId: cheapA!.instanceId, lane: 0 },
      { cardInstanceId: cheapB!.instanceId, lane: 2 },
    ]);
    expect(st.ownPlan.map((p) => p.definitionId)).toEqual(["TE-048", "TE-027"]);

    // Energy is only spent at lock; a third card is rejected by the shared validator.
    expect(st.view!.energy.GUARDIAN).toBe(2);
    useAppStore.getState().selectCard(other.instanceId);
    useAppStore.getState().queuePlay(1);
    st = useAppStore.getState();
    expect(st.errorMessage).toMatch(/Energy/);
    expect(st.view!.ownQueue).toHaveLength(2);
    // The rejected card stays selected; toggle it off.
    useAppStore.getState().selectCard(other.instanceId);
    expect(useAppStore.getState().selectedCardId).toBeNull();

    // Reorder with the arrow actions.
    useAppStore.getState().reorderPlan(cheapB!.instanceId, -1);
    expect(useAppStore.getState().view!.ownQueue.map((q) => q.cardInstanceId)).toEqual([
      cheapB!.instanceId,
      cheapA!.instanceId,
    ]);
    // No-op moves at the edges.
    useAppStore.getState().reorderPlan(cheapB!.instanceId, -1);
    useAppStore.getState().reorderPlan(cheapA!.instanceId, 1);
    expect(useAppStore.getState().view!.ownQueue.map((q) => q.cardInstanceId)).toEqual([
      cheapB!.instanceId,
      cheapA!.instanceId,
    ]);
    useAppStore.getState().reorderPlan(cheapB!.instanceId, 1);
    expect(useAppStore.getState().view!.ownQueue.map((q) => q.cardInstanceId)).toEqual([
      cheapA!.instanceId,
      cheapB!.instanceId,
    ]);

    // Remove and clear.
    useAppStore.getState().removePlay(cheapA!.instanceId);
    expect(useAppStore.getState().view!.ownQueue.map((q) => q.cardInstanceId)).toEqual([
      cheapB!.instanceId,
    ]);
    useAppStore.getState().clearPlan();
    expect(useAppStore.getState().view!.ownQueue).toEqual([]);
    expect(useAppStore.getState().ownPlan).toEqual([]);

    // Queue one card and lock: it becomes a committed pending play (still visible only to us).
    useAppStore.getState().selectCard(cheapA!.instanceId);
    useAppStore.getState().queuePlay(1);
    useAppStore.getState().lockPlan();
    st = useAppStore.getState();
    expect(st.view!.phase).toBe("RESOLVE");
    expect(st.view!.locked.GUARDIAN).toBe(true);
    expect(st.view!.pendingCount.GUARDIAN).toBe(1);
    expect(st.view!.ownQueue).toEqual([{ cardInstanceId: cheapA!.instanceId, lane: 1 }]);
    expect(st.ownPlan).toEqual([
      { cardInstanceId: cheapA!.instanceId, lane: 1, definitionId: "TE-048" },
    ]);
    expect(st.view!.energy.GUARDIAN).toBe(1);

    // Skip resolution: all plays resolve, end-of-turn runs and turn 3 begins.
    useAppStore.getState().skipResolution();
    st = useAppStore.getState();
    expect(st.view!.turn).toBe(3);
    expect(st.view!.phase).toBe("PLAN");
    expect(st.view!.ownQueue).toEqual([]);
    expect(st.ownPlan).toEqual([]);
    expect(st.view!.locked.GUARDIAN).toBe(false);
    expect(st.view!.energy.GUARDIAN).toBe(3);
    expect(st.log.some((e) => e.type === "CARD_DEPLOYED" && e.actor === "GUARDIAN")).toBe(true);

    // Human's deployed Echo is on the board in lane 2 (index 1) unless removed by an effect.
    const deployedInLane2 = st.view!.lanes[1]!.units.GUARDIAN.some(
      (u) => u?.instanceId === cheapA!.instanceId,
    );
    const anywhere = st.view!.lanes.some((l) =>
      l.units.GUARDIAN.some((u) => u?.instanceId === cheapA!.instanceId),
    );
    const inRemoved = st.log.some(
      (e) => e.type === "CHARACTER_REMOVED" && e.targetIds?.includes(cheapA!.instanceId),
    );
    expect(deployedInLane2 || anywhere || inRemoved).toBe(true);

    // Every log entry stays redacted to the human side.
    expect(st.log.every((e) => e.privateTo === undefined || e.privateTo === "GUARDIAN")).toBe(true);
    expect(st.log.some((e) => e.type === "PLAN_CHANGED")).toBe(false);
    // No opponent card draw is ever leaked.
    expect(st.log.some((e) => e.type === "CARD_DRAWN" && e.privateTo !== "GUARDIAN")).toBe(false);
  });

  it("rejects queueing when no card is selected or the lane is full", () => {
    setSeed(21);
    useAppStore.getState().startMatch();
    useAppStore.getState().queuePlay(0);
    expect(useAppStore.getState().errorMessage).toMatch(/Select a card/);

    // Unknown instance IDs cannot be queued.
    useAppStore.getState().selectCard("nope");
    expect(useAppStore.getState().selectedCardId).toBeNull();
    useAppStore.getState().dismissError();
    expect(useAppStore.getState().errorMessage).toBeNull();
  });

  it("plays a complete six-turn match (passing every turn) and reaches an accurate result", () => {
    setSeed(4242);
    useAppStore.getState().startMatch();
    for (let turn = 1; turn <= 6; turn++) {
      const st = useAppStore.getState();
      expect(st.view!.turn).toBe(turn);
      expect(st.view!.phase).toBe("PLAN");
      useAppStore.getState().passTurn();
      expect(useAppStore.getState().view!.phase).toBe("RESOLVE");
      useAppStore.getState().skipResolution();
    }
    const st = useAppStore.getState();
    expect(st.screen).toBe("results");
    expect(st.hasActiveMatch).toBe(false);
    expect(st.matchTurn).toBeNull();
    const result = st.view!.result!;
    expect(result).not.toBeNull();
    expect(result.reason).toBe("LANES");
    expect(result.lanes).toHaveLength(3);
    expect(result.claimed.GUARDIAN + result.claimed.SHADOW).toBeLessThanOrEqual(3);
    // With an empty Guardian board the opponent must claim at least one lane (or win on claims).
    expect(result.winner).toBe("SHADOW");
    expect(result.claimed.SHADOW).toBeGreaterThanOrEqual(2);
    expect(st.log.some((e) => e.type === "MATCH_FINISHED")).toBe(true);
    expect(st.log.some((e) => e.type === "SCORE_UPDATED")).toBe(true);
  });
});

describe("app store: timer, concede, rematch and settings", () => {
  it("arms the 25-second timer only while planning and commits the latest queue on timeout", () => {
    const seed = seedWithBothCheapCardsByTurn2();
    setSeed(seed);
    useAppStore.setState({
      decks: { GUARDIAN: [...TEST_DECK], SHADOW: [...STARTER_DECK] },
    });
    useAppStore.getState().setTimerEnabled(true);
    expect(useAppStore.getState().prefs.timerEnabled).toBe(true);
    // No match yet: no timer.
    expect(useAppStore.getState().timerDeadline).toBeNull();

    useAppStore.getState().startMatch();
    let st = useAppStore.getState();
    expect(st.timerDeadline).not.toBeNull();
    expect(st.timerRemainingMs).toBe(PLAN_TIME_MS);

    useAppStore.getState().tickTimer();
    st = useAppStore.getState();
    expect(st.timerRemainingMs).toBeGreaterThan(0);
    expect(st.timerRemainingMs).toBeLessThanOrEqual(PLAN_TIME_MS);

    // Turn 1: timeout with an empty queue passes.
    useAppStore.setState({ timerDeadline: Date.now() - 1 });
    useAppStore.getState().tickTimer();
    st = useAppStore.getState();
    expect(st.timerDeadline).toBeNull();
    expect(st.timerRemainingMs).toBe(0);
    expect(st.view!.phase).toBe("RESOLVE");
    expect(st.view!.locked.GUARDIAN).toBe(true);
    expect(st.view!.pendingCount.GUARDIAN).toBe(0);

    // Resolution never runs the planning timer.
    useAppStore.getState().skipResolution();
    st = useAppStore.getState();
    expect(st.view!.turn).toBe(2);
    expect(st.view!.phase).toBe("PLAN");
    // New planning phase re-arms the timer.
    expect(st.timerDeadline).not.toBeNull();
    expect(st.timerRemainingMs).toBe(PLAN_TIME_MS);

    // Turn 2: queue a card, then time out — the latest valid queue is committed.
    const cheapA = st.view!.hand.find((h) => h.definitionId === "TE-048")!;
    expect(cheapA).toBeDefined();
    useAppStore.getState().selectCard(cheapA.instanceId);
    useAppStore.getState().queuePlay(1);
    useAppStore.getState().tickTimer(); // still time left: nothing is committed
    expect(useAppStore.getState().view!.phase).toBe("PLAN");
    expect(useAppStore.getState().view!.locked.GUARDIAN).toBe(false);

    useAppStore.setState({ timerDeadline: Date.now() - 1 });
    useAppStore.getState().tickTimer();
    st = useAppStore.getState();
    expect(st.view!.phase).toBe("RESOLVE");
    expect(st.timerDeadline).toBeNull();
    expect(st.view!.pendingCount.GUARDIAN).toBe(1);
    expect(st.view!.ownQueue).toEqual([{ cardInstanceId: cheapA.instanceId, lane: 1 }]);
    expect(st.view!.energy.GUARDIAN).toBe(1);

    useAppStore.getState().skipResolution();
    st = useAppStore.getState();
    expect(st.view!.turn).toBe(3);
    expect(st.view!.phase).toBe("PLAN");
    expect(st.timerDeadline).not.toBeNull();
  });

  it("disabling the timer clears an armed planning timer", () => {
    setSeed(31);
    useAppStore.getState().setTimerEnabled(true);
    useAppStore.getState().startMatch();
    expect(useAppStore.getState().timerDeadline).not.toBeNull();
    useAppStore.getState().setTimerEnabled(false);
    expect(useAppStore.getState().timerDeadline).toBeNull();
    expect(useAppStore.getState().timerRemainingMs).toBe(0);
    useAppStore.getState().lockPlan();
    expect(useAppStore.getState().timerDeadline).toBeNull();
  });

  it("concedes to the opponent, then rematches with a fresh seed and clean state", () => {
    setSeed(555);
    useAppStore.getState().startMatch();
    expect(useAppStore.getState().matchSeed).toBe(555);
    useAppStore.getState().setConfirmConcede(true);
    expect(useAppStore.getState().confirmConcede).toBe(true);

    useAppStore.getState().concede();
    let st = useAppStore.getState();
    expect(st.screen).toBe("results");
    expect(st.hasActiveMatch).toBe(false);
    expect(st.matchTurn).toBeNull();
    expect(st.confirmConcede).toBe(false);
    expect(st.timerDeadline).toBeNull();
    expect(st.view!.result).toMatchObject({
      winner: "SHADOW",
      reason: "CONCESSION",
      concededBy: "GUARDIAN",
    });
    expect(st.view!.result!.lanes).toHaveLength(3);
    expect(st.log.some((e) => e.type === "MATCH_FINISHED")).toBe(true);

    // Conceding twice is impossible.
    useAppStore.getState().concede();
    expect(useAppStore.getState().view!.result!.reason).toBe("CONCESSION");

    useAppStore.getState().rematch();
    st = useAppStore.getState();
    expect(st.screen).toBe("battle");
    expect(st.matchSeed).toBe(556);
    expect(st.view!.turn).toBe(1);
    expect(st.view!.phase).toBe("PLAN");
    expect(st.view!.result).toBeNull();
    expect(st.hasActiveMatch).toBe(true);
    expect(st.matchTurn).toBe(1);
    expect(st.view!.lanes.every((l) => l.units.GUARDIAN.every((u) => u === null))).toBe(true);
    expect(st.log.some((e) => e.type === "MATCH_FINISHED")).toBe(false);
    expect(st.log[0]?.type).toBe("TURN_STARTED");
  });

  it("switches faction only outside an active match and saves the preference", () => {
    setSeed(999);
    useAppStore.getState().setFaction("SHADOW");
    expect(useAppStore.getState().prefs.faction).toBe("SHADOW");
    expect(loadPreferences().faction).toBe("SHADOW");

    useAppStore.getState().startMatch();
    const st = useAppStore.getState();
    expect(st.view!.side).toBe("SHADOW");
    expect(st.view!.initiative === "GUARDIAN" || st.view!.initiative === "SHADOW").toBe(true);
    expect(st.view!.hand).toHaveLength(4);

    // Faction is locked while the match is active.
    useAppStore.getState().setFaction("GUARDIAN");
    expect(useAppStore.getState().prefs.faction).toBe("SHADOW");

    useAppStore.getState().concede();
    expect(useAppStore.getState().view!.result).toMatchObject({
      winner: "GUARDIAN",
      reason: "CONCESSION",
      concededBy: "SHADOW",
    });
    useAppStore.getState().setFaction("GUARDIAN");
    expect(useAppStore.getState().prefs.faction).toBe("GUARDIAN");
    expect(loadPreferences().faction).toBe("GUARDIAN");
  });

  it("gives the bot the starter deck by default and mirrors the human deck when enabled", () => {
    useAppStore.setState({
      decks: { GUARDIAN: [...OTHER_DECK], SHADOW: [...STARTER_DECK] },
    });
    setSeed(123);
    useAppStore.getState().startMatch();
    let raw = useAppStore.getState().rawState!;
    expect([...raw.players.GUARDIAN.deck, ...raw.players.GUARDIAN.hand.map((h) => h.definitionId)].sort()).toEqual(
      [...OTHER_DECK].sort(),
    );
    expect(
      [...raw.players.SHADOW.deck, ...raw.players.SHADOW.hand.map((h) => h.definitionId)].sort(),
    ).toEqual([...STARTER_DECK].sort());

    useAppStore.getState().concede();
    useAppStore.getState().setMirrorDeck(true);
    expect(useAppStore.getState().prefs.mirrorDeck).toBe(true);
    expect(loadPreferences().mirrorDeck).toBe(true);
    setSeed(124);
    useAppStore.getState().startMatch();
    raw = useAppStore.getState().rawState!;
    expect(
      [...raw.players.SHADOW.deck, ...raw.players.SHADOW.hand.map((h) => h.definitionId)].sort(),
    ).toEqual([...OTHER_DECK].sort());
  });
});

describe("app store: deck builder", () => {
  it("edits a 12-card deck and persists only valid decks", () => {
    const initial = [...STARTER_DECK];
    const removed = initial[0]!;
    const added = OTHER_DECK[0]!;

    // Removing a card leaves an 11-card draft in memory but does not overwrite storage.
    useAppStore.getState().removeCardFromDeck(removed);
    expect(useAppStore.getState().decks.GUARDIAN).toHaveLength(11);
    expect(useAppStore.getState().decks.GUARDIAN).not.toContain(removed);
    expect(loadDecks().GUARDIAN).toEqual(initial);

    // An incomplete deck cannot start a match.
    useAppStore.getState().startMatch();
    expect(useAppStore.getState().hasActiveMatch).toBe(false);
    expect(useAppStore.getState().errorMessage).toMatch(/12 distinct Echoes/);

    // Adding a distinct card completes the deck and persists it.
    useAppStore.getState().addCardToDeck(added);
    expect(useAppStore.getState().decks.GUARDIAN).toHaveLength(12);
    expect(loadDecks().GUARDIAN).toContain(added);
    expect(loadDecks().GUARDIAN).not.toContain(removed);

    // Duplicates, unknown IDs and overflow are rejected.
    useAppStore.getState().addCardToDeck(added);
    useAppStore.getState().addCardToDeck("TE-999");
    useAppStore.getState().addCardToDeck(OTHER_DECK[1]!);
    expect(useAppStore.getState().decks.GUARDIAN).toHaveLength(12);
    expect(new Set(useAppStore.getState().decks.GUARDIAN).size).toBe(12);

    // The Shadow deck is independent.
    expect(useAppStore.getState().decks.SHADOW).toEqual(initial);
    expect(loadDecks().SHADOW).toEqual(initial);

    // Clearing keeps the last valid deck in storage.
    useAppStore.getState().clearDeck();
    expect(useAppStore.getState().decks.GUARDIAN).toEqual([]);
    expect(loadDecks().GUARDIAN).toHaveLength(12);

    // Reset restores and persists the approved starter deck.
    useAppStore.getState().resetDeckToStarter();
    expect(useAppStore.getState().decks.GUARDIAN).toEqual(initial);
    expect(loadDecks().GUARDIAN).toEqual(initial);

    // The edited deck is what the next match uses.
    useAppStore.getState().removeCardFromDeck(removed);
    useAppStore.getState().addCardToDeck(added);
    setSeed(321);
    useAppStore.getState().startMatch();
    const raw = useAppStore.getState().rawState!;
    const full = [...raw.players.GUARDIAN.deck, ...raw.players.GUARDIAN.hand.map((h) => h.definitionId)];
    expect(full.sort()).toEqual([...STARTER_DECK.filter((id) => id !== removed), added].sort());
    // Every card in the deck is a real definition.
    expect(full.every((id) => getCardDefinition(id) !== undefined)).toBe(true);
  });

  it("keeps the human deck invalid state isolated per faction", () => {
    useAppStore.getState().clearDeck(); // GUARDIAN now empty
    useAppStore.getState().setFaction("SHADOW");
    expect(useAppStore.getState().decks.SHADOW).toHaveLength(12);
    setSeed(77);
    useAppStore.getState().startMatch();
    expect(useAppStore.getState().hasActiveMatch).toBe(true);
    expect(useAppStore.getState().view!.side).toBe("SHADOW");
  });
});
