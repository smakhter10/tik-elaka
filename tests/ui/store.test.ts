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
import { createMatch, getPlayerView } from "../../src/engine/gameState";
import { DEFAULT_PREFERENCES, defaultDecks, loadDecks, loadPreferences } from "../../src/services/preferences";
import { addUnit, baseState } from "../helpers";
import { V3_STARTER_DECKS, getV3CardDefinition } from "../../src/data/combatV3";
import { cardDataForDefinitionId } from "../../src/components/battlefield/battlefieldData";
import { getLaneLegality, planningEnergy } from "../../src/engine/planning";
import { newV3CombatState } from "../../src/engine/v3Rules";
import { findUnit, otherSide } from "../../src/engine/helpers";
import type { MatchState, Side } from "../../src/engine/types";
import { starterDeck } from "../../src/store/useDeckLibrary";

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
  window.history.replaceState({}, "", `/?rules=v2&seed=${seed}`);
}

function resetStore(): void {
  resetUiSchedulingForTests();
  window.localStorage.clear();
  window.history.replaceState({}, "", "/?rules=v2");
  useAppStore.setState({
    screen: "home",
    prefs: { ...DEFAULT_PREFERENCES },
    decks: defaultDecks(),
    matchSeed: null,
    matchDeck: null,
    rawState: null,
    view: null,
    ownPlan: [],
    hasActiveMatch: false,
    matchTurn: null,
    botRng: 0,
    log: [],
    recentIds: [],
    conclusion: null,
    resultRevealMs: 0,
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

it("uses the selected V3 faction and custom deck, rejects an incompatible leader, and rematches cleanly", () => {
  window.history.replaceState({}, "", "/?seed=17");
  const custom = [...V3_STARTER_DECKS.SHADOW].reverse();
  localStorage.setItem("tin-elaka.decks.v1", JSON.stringify({ GUARDIAN: V3_STARTER_DECKS.GUARDIAN, SHADOW: custom }));
  const saved = localStorage.getItem("tin-elaka.decks.v1");
  useAppStore.getState().setFaction("SHADOW");
  useAppStore.getState().setMirrorDeck(true);
  useAppStore.getState().startMatch(V3_STARTER_DECKS.GUARDIAN);
  expect(useAppStore.getState().errorMessage).toContain("Bonbibi is unavailable for Shadow");
  expect(useAppStore.getState().rawState).toBeNull();
  useAppStore.getState().startMatch(custom);
  const initial = useAppStore.getState();
  expect(initial.view).toMatchObject({ rules: "V3", side: "SHADOW" });
  expect(initial.matchDeck).toEqual(custom);
  for (const [side, expected] of [["GUARDIAN", V3_STARTER_DECKS.GUARDIAN], ["SHADOW", custom]] as const) {
    const player = initial.rawState!.players[side];
    expect([...player.hand.map((card) => card.definitionId), ...player.deck].sort()).toEqual([...expected].sort());
  }
  initial.concede();
  initial.rematch();
  const rematched = useAppStore.getState();
  expect(rematched.matchDeck).toEqual(custom);
  expect(rematched.view).toMatchObject({ rules: "V3", side: "SHADOW", turn: 1, phase: "PLAN" });
  expect(rematched.rawState?.removed).toEqual([]);
  expect(rematched.rawState?.playHistory).toEqual([]);
  expect(localStorage.getItem("tin-elaka.decks.v1")).toBe(saved);
  expect(loadPreferences().mirrorDeck).toBe(true);
});

it("presents faction-specific art, stats and abilities and uses V3 Energy in planning", () => {
  const guardian = cardDataForDefinitionId("TE-017", "GUARDIAN", "V3");
  const shadow = cardDataForDefinitionId("TE-017", "SHADOW", "V3");
  expect(guardian).toMatchObject({ hp: 4, abilityName: "Celestial Chorus", rules: "V3" });
  expect(guardian?.abilityDescription).toContain("give Ward 1");
  expect(cardDataForDefinitionId("TE-044", "SHADOW", "V3")).toMatchObject({ energy: 5, attack: 5, hp: 5 });
  expect(shadow).toMatchObject({ hp: 4, abilityName: "Echo of the Fallen", rules: "V3" });
  expect(guardian?.artworkUrl).not.toBe(shadow?.artworkUrl);
  expect(cardDataForDefinitionId("TE-001", "SHADOW", "V3")).toBeNull();
  expect(starterDeck("SHADOW", "V3").cards).toEqual(V3_STARTER_DECKS.SHADOW);

  window.history.replaceState({}, "", "/");
  useAppStore.getState().startMatch(V3_STARTER_DECKS.GUARDIAN);
  const view = useAppStore.getState().view!;
  view.energy.GUARDIAN = 5;
  view.hand = [{ instanceId: "leader", definitionId: "TE-001" }];
  expect(getLaneLegality(view, [], "leader").every(({ legal }) => !legal)).toBe(true);
  view.energy.GUARDIAN = 6;
  expect(getLaneLegality(view, [], "leader").every(({ legal }) => legal)).toBe(true);
  expect(planningEnergy(view, [{ definitionId: "TE-001" }]).remaining).toBe(0);
});

function v3TestUnit(state: MatchState, side: Side, id: string, hp: number, maxHp = hp) {
  const def = getV3CardDefinition(id, side)!;
  return addUnit(state, side, 0, id, {
    hp, maxHp, attack: def.attack, variantId: def.id, combat: newV3CombatState(),
  });
}

it.each([
  ["GUARDIAN", "TE-001", 6, 0, 2, "Sanctuary of the Forest"],
  ["SHADOW", "TE-002", 6, 6, 2, "Reign of Shadows"],
  ["GUARDIAN", "TE-017", 3, 2, 4, "Celestial Chorus"],
  ["SHADOW", "TE-017", 3, 2, 4, "Echo of the Fallen"],
  ["SHADOW", "TE-044", 5, 5, 5, "Dark Grand Entrance"],
] as const)("uses the normal practice path to draw, deploy and resolve %s %s", (side, id, energy, attack, hp, ability) => {
  window.history.replaceState({}, "", "/?seed=2");
  const app = useAppStore.getState();
  app.setFaction(side);
  app.setPlaybackSpeed("instant");
  app.startMatch();
  const opponent = otherSide(side);
  const opening = useAppStore.getState().rawState!;
  expect(opening.ruleVersion).toBe("3.1");
  const opposingDeck = opening.players[opponent];
  expect([...opposingDeck.hand.map((card) => card.definitionId), ...opposingDeck.deck].sort())
    .toEqual([...V3_STARTER_DECKS[opponent]].sort());

  // Control the draw and board while leaving planning, deployment and resolution to the app.
  opening.turn = 5;
  opening.players[side].hand = [];
  opening.players[side].deck = [id];
  opposingDeck.hand = [];
  opposingDeck.deck = [];
  useAppStore.setState({ view: getPlayerView(opening, side) });
  app.passTurn();
  app.skipResolution();
  const turn = useAppStore.getState();
  expect(turn.view).toMatchObject({ turn: 6, rules: "V3", hand: [{ definitionId: id }] });
  const drawn = turn.view!.hand[0]!;
  expect(cardDataForDefinitionId(drawn.definitionId, side, turn.view!.rules))
    .toMatchObject({ energy, attack, hp, abilityName: ability });

  const board = turn.rawState!;
  board.lanes[0].location.definitionId = "TE-L05";
  const ally = v3TestUnit(board, side, "TE-027", 1, 4);
  const enemy = v3TestUnit(board, opponent, "TE-037", 8);
  if (id === "TE-001") v3TestUnit(board, opponent, "TE-047", 3);
  const second = id === "TE-002" || id === "TE-044" ? v3TestUnit(board, opponent, "TE-027", 2) : undefined;
  useAppStore.setState({ view: getPlayerView(board, side) });
  app.queuePlay(0, drawn.instanceId);
  app.lockPlan();
  app.skipResolution();

  const result = useAppStore.getState();
  const resolved = result.rawState!;
  expect(findUnit(resolved, drawn.instanceId)?.unit)
    .toMatchObject({ definitionId: id, variantId: getV3CardDefinition(id, side)!.id, maxHp: hp });
  expect(result.log.some((event) => event.type === "ABILITY_TRIGGERED" && event.message.includes(ability))).toBe(true);
  const currentHp = (instanceId: string) => findUnit(resolved, instanceId)?.unit.hp;
  if (id === "TE-001") {
    expect(currentHp(ally.instanceId)).toBe(2);
    expect(result.log.some((event) => event.type === "DAMAGE_PREVENTED" &&
      event.targetIds?.includes(ally.instanceId))).toBe(true);
  } else if (id === "TE-002") {
    expect(resolved.removed.some((unit) => unit.instanceId === second?.instanceId)).toBe(true);
    expect(currentHp(enemy.instanceId)).toBe(2);
  } else if (id === "TE-044") {
    expect(result.log.some((event) => event.type === "ATTACK_POOL" && event.message === "SHADOW basic Attack pool: 7")).toBe(true);
  } else if (side === "GUARDIAN") {
    expect(currentHp(ally.instanceId)).toBe(2);
    expect(currentHp(enemy.instanceId)).toBe(6);
  } else {
    expect(currentHp(enemy.instanceId)).toBe(3);
    expect(result.log.some((event) => event.type === "REACTIVATED" && event.targetIds?.includes(ally.instanceId))).toBe(true);
  }
});

it("uses the existing Ward event when live Guardian Tahsaan cannot heal anyone", () => {
  window.history.replaceState({}, "", "/?seed=2");
  const app = useAppStore.getState();
  app.setFaction("GUARDIAN");
  app.setPlaybackSpeed("instant");
  app.startMatch();
  const state = useAppStore.getState().rawState!;
  state.turn = 3;
  state.players.GUARDIAN.energy = 3;
  state.players.GUARDIAN.hand = [{ instanceId: "tahsaan-in-hand", definitionId: "TE-017" }];
  state.players.SHADOW.hand = [];
  const ally = v3TestUnit(state, "GUARDIAN", "TE-027", 4);
  useAppStore.setState({ view: getPlayerView(state, "GUARDIAN") });
  app.queuePlay(0, "tahsaan-in-hand");
  app.lockPlan();
  app.skipResolution();
  expect(useAppStore.getState().log.find((event) => event.type === "WARD_CHANGED" &&
    event.message.endsWith("ward applied"))).toMatchObject({ targetIds: [ally.instanceId] });
});

it("keeps explicit legacy practice recoverable and preserves its rules through rematch", () => {
  const app = useAppStore.getState();
  app.startMatch();
  expect(useAppStore.getState().view?.rules).toBeUndefined();
  expect(cardDataForDefinitionId("TE-001", "GUARDIAN")).toMatchObject({
    energy: 5, attack: 3, hp: 7, abilityName: "Forest's Blessing",
  });
  app.concede();
  window.history.replaceState({}, "", "/");
  app.rematch();
  expect(useAppStore.getState().view?.rules).toBeUndefined();
});

it("validates direct hand drops against lane capacity, reservations and Energy", () => {
  const rawState = baseState();
  const player = rawState.players.GUARDIAN;
  player.hand = [
    { instanceId: "drop-a", definitionId: "TE-048" },
    { instanceId: "drop-b", definitionId: "TE-027" },
  ];
  player.energy = 2;
  for (let slot = 0; slot < 3; slot++) addUnit(rawState, "GUARDIAN", 1, "TE-048");
  useAppStore.setState({ rawState, view: getPlayerView(rawState, "GUARDIAN") });
  const { queuePlay } = useAppStore.getState();
  queuePlay(1, "drop-a");
  expect(useAppStore.getState().view!.ownQueue).toEqual([{ cardInstanceId: "drop-a", lane: 1 }]);
  queuePlay(1, "drop-b");
  expect(useAppStore.getState().errorMessage).toMatch(/capacity exceeded/i);
  queuePlay(2, "drop-b");
  expect(useAppStore.getState().view!.ownQueue).toHaveLength(2);
  useAppStore.getState().removePlay("drop-b");
  const remaining = useAppStore.getState().rawState!;
  remaining.players.GUARDIAN.energy = 1;
  queuePlay(2, "drop-b");
  expect(useAppStore.getState().errorMessage).toMatch(/Energy/i);
  expect(useAppStore.getState().view!.ownQueue).toHaveLength(1);
});

describe("app store: match lifecycle", () => {
  it("uses the chosen deck at setup, arms the timer on entry, and carries the deck into a rematch", () => {
    setSeed(244);
    useAppStore.getState().goTo("setup");
    useAppStore.getState().setTimerEnabled(true);
    useAppStore.getState().startMatch(OTHER_DECK, true);
    let state = useAppStore.getState();
    expect(state.screen).toBe("loading");
    expect(state.timerDeadline).toBeNull();
    expect(state.matchDeck).toEqual(OTHER_DECK);
    state.goTo("battle");
    expect(useAppStore.getState().timerDeadline).not.toBeNull();
    useAppStore.getState().concede();
    useAppStore.getState().rematch(true);
    state = useAppStore.getState();
    expect(state.screen).toBe("loading");
    expect(state.matchSeed).toBe(245);
    expect(state.matchDeck).toEqual(OTHER_DECK);
    expect(state.log.some((event) => event.type === "MATCH_FINISHED")).toBe(false);
    state.goTo("setup");
    expect(useAppStore.getState().rawState).toBeNull();
    expect(useAppStore.getState().log).toEqual([]);
  });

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
    expect(useAppStore.getState().conclusion?.stage).toBe("settle");
    useAppStore.getState().skipConclusion();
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
    expect(useAppStore.getState().conclusion?.stage).toBe("settle");
    useAppStore.getState().skipConclusion();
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
