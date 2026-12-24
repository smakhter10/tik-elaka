import { describe, expect, it } from "vitest";
import { createMatch, getPlayerView } from "../../src/engine/gameState";
import { applyCommand, resolveNext } from "../../src/engine/gameEngine";
import { resolveFinalScores, getLaneScores } from "../../src/engine/scoring";
import { STARTER_DECK } from "../../src/data/index";
import { simulateMatch } from "../../src/ai/simulate";
import {
  addUnit,
  baseState,
  eventsOfType,
  forceEndTurn,
  resolveTurn,
  setHand,
  unitAt,
} from "../helpers";
import { findUnit } from "../../src/engine/helpers";
import type { CardInstance, LaneIndex, MatchState } from "../../src/engine/types";

function u(state: MatchState, ref: CardInstance | string): CardInstance {
  const id = typeof ref === "string" ? ref : ref.instanceId;
  const found = findUnit(state, id);
  if (!found) throw new Error(`Unit ${id} is not on the board`);
  return found.unit;
}

/** Combat V2 §9: lane score = sum of current HP of living friendly occupants. */
function laneHpTotalOf(state: MatchState, side: "GUARDIAN" | "SHADOW", lane: LaneIndex): number {
  let sum = 0;
  for (const unit of state.lanes[lane].units[side]) {
    if (unit) sum += unit.hp;
  }
  return sum;
}

function passTurn(state: MatchState): { state: MatchState; events: ReturnType<typeof resolveTurn>["events"] } {
  let s = structuredClone(state);
  const events: ReturnType<typeof resolveTurn>["events"] = [];
  for (const side of ["GUARDIAN", "SHADOW"] as const) {
    const res = applyCommand(s, { type: "PASS", side });
    expect(res.error).toBeUndefined();
    s = res.state;
    events.push(...res.events);
  }
  const resolved = resolveTurn(s);
  return { state: resolved.state, events: [...events, ...resolved.events] };
}

describe("match setup", () => {
  it("creates a match in REVEAL with 4-card hands, 8-card decks, and concealed lanes", () => {
    const state = createMatch(
      { guardianDeck: STARTER_DECK, shadowDeck: STARTER_DECK, locationIds: ["TE-L01", "TE-L02", "TE-L03"], revealOrder: [0, 1, 2] },
      42,
    );
    expect(state.phase).toBe("REVEAL");
    expect(state.turn).toBe(1);
    expect(state.players.GUARDIAN.hand).toHaveLength(4);
    expect(state.players.SHADOW.hand).toHaveLength(4);
    expect(state.players.GUARDIAN.deck).toHaveLength(8);
    expect(state.lanes.every((l) => !l.location.revealed)).toBe(true);
  });

  it("rejects invalid decks", () => {
    expect(() =>
      createMatch({ guardianDeck: STARTER_DECK.slice(0, 11), shadowDeck: STARTER_DECK }, 1),
    ).toThrow();
    expect(() =>
      createMatch(
        { guardianDeck: [...STARTER_DECK.slice(0, 11), STARTER_DECK[0] as string], shadowDeck: STARTER_DECK },
        1,
      ),
    ).toThrow();
  });

  it("START_MATCH reveals lane 1, sets Energy 1, and enters PLAN", () => {
    const state = createMatch(
      { guardianDeck: STARTER_DECK, shadowDeck: STARTER_DECK, locationIds: ["TE-L01", "TE-L02", "TE-L03"], revealOrder: [0, 1, 2] },
      42,
    );
    const res = applyCommand(state, { type: "START_MATCH" });
    expect(res.error).toBeUndefined();
    expect(res.state.phase).toBe("PLAN");
    expect(res.state.players.GUARDIAN.energy).toBe(1);
    expect(res.state.players.SHADOW.energy).toBe(1);
    expect(res.state.lanes[0].location.revealed).toBe(true);
    expect(res.state.lanes[1].location.revealed).toBe(false);
    expect(eventsOfType(res.events, "LOCATION_REVEALED")).toHaveLength(1);
  });

  it("uses reveal order independently of physical lane order", () => {
    const state = createMatch(
      {
        guardianDeck: STARTER_DECK,
        shadowDeck: STARTER_DECK,
        locationIds: ["TE-L01", "TE-L02", "TE-L03"],
        revealOrder: [2, 0, 1],
      },
      7,
    );
    const started = applyCommand(state, { type: "START_MATCH" }).state;
    expect(started.lanes[2].location.revealed).toBe(true);
    expect(started.lanes[0].location.revealed).toBe(false);
    const turn2 = passTurn(started).state;
    expect(turn2.lanes[0].location.revealed).toBe(true);
    expect(turn2.lanes[1].location.revealed).toBe(false);
    const turn3 = passTurn(turn2).state;
    expect(turn3.lanes[1].location.revealed).toBe(true);
  });

  it("is deterministic for the same seed and differs across seeds", () => {
    const a = createMatch({ guardianDeck: STARTER_DECK, shadowDeck: STARTER_DECK }, 99);
    const b = createMatch({ guardianDeck: STARTER_DECK, shadowDeck: STARTER_DECK }, 99);
    expect(a).toEqual(b);
    const c = createMatch({ guardianDeck: STARTER_DECK, shadowDeck: STARTER_DECK }, 100);
    expect(c.players.GUARDIAN.hand).not.toEqual(a.players.GUARDIAN.hand);
  });
});

describe("turn schedule", () => {
  it("sets Energy to turn number, draws on turns 2-6, alternates initiative", () => {
    let state = baseState({ initiative: "GUARDIAN" });
    expect(state.turn).toBe(1);
    expect(state.initiative).toBe("GUARDIAN");
    expect(state.players.GUARDIAN.energy).toBe(1);
    expect(state.players.GUARDIAN.hand).toHaveLength(4);

    const result = passTurn(state);
    state = result.state;
    expect(state.turn).toBe(2);
    expect(state.initiative).toBe("SHADOW");
    expect(state.players.GUARDIAN.energy).toBe(2);
    expect(state.players.SHADOW.energy).toBe(2);
    expect(state.players.GUARDIAN.hand).toHaveLength(5);
    expect(state.players.SHADOW.hand).toHaveLength(5);

    for (let t = 3; t <= 6; t++) {
      state = passTurn(state).state;
      expect(state.turn).toBe(t);
      expect(state.players.GUARDIAN.energy).toBe(t);
      expect(state.players.GUARDIAN.hand).toHaveLength(4 + (t - 1));
      expect(state.initiative).toBe(t % 2 === 1 ? "GUARDIAN" : "SHADOW");
    }
    // Finish the turn-6 end phase.
    state = passTurn(state).state;
    expect(state.phase).toBe("FINISHED");
    expect(state.result).not.toBeNull();
  });

  it("does not draw when the deck is empty", () => {
    let state = baseState();
    state.players.GUARDIAN.deck = [];
    const handBefore = state.players.GUARDIAN.hand.length;
    state = passTurn(state).state;
    expect(state.players.GUARDIAN.hand.length).toBe(handBefore);
  });
});

describe("plan validation and commands", () => {
  it("rejects insufficient Energy without mutating state", () => {
    const state = baseState();
    setHand(state, "GUARDIAN", ["TE-002"]); // Chhayaraj costs 6, Energy 1
    const card = state.players.GUARDIAN.hand[0]!;
    const res = applyCommand(state, {
      type: "QUEUE_PLAY",
      side: "GUARDIAN",
      cardInstanceId: card.instanceId,
      lane: 0,
    });
    expect(res.error).toMatch(/Insufficient Energy/);
    expect(res.state).toBe(state);
  });

  it("rejects duplicate, unknown, wrong-owner, wrong-phase and locked edits", () => {
    const state = baseState();
    const hand = setHand(state, "GUARDIAN", ["TE-027", "TE-048"]);
    const first = hand[0]!;
    const queued = applyCommand(state, {
      type: "QUEUE_PLAY",
      side: "GUARDIAN",
      cardInstanceId: first.instanceId,
      lane: 0,
    });
    expect(queued.error).toBeUndefined();

    // Duplicate
    const dup = applyCommand(queued.state, {
      type: "QUEUE_PLAY",
      side: "GUARDIAN",
      cardInstanceId: first.instanceId,
      lane: 1,
    });
    expect(dup.error).toBeTruthy();

    // Unknown card
    const unknown = applyCommand(queued.state, {
      type: "QUEUE_PLAY",
      side: "GUARDIAN",
      cardInstanceId: "nope",
      lane: 0,
    });
    expect(unknown.error).toBeTruthy();

    // Wrong owner (shadow's hand card)
    const shadowCard = queued.state.players.SHADOW.hand[0]!;
    const wrongOwner = applyCommand(queued.state, {
      type: "QUEUE_PLAY",
      side: "GUARDIAN",
      cardInstanceId: shadowCard.instanceId,
      lane: 0,
    });
    expect(wrongOwner.error).toBeTruthy();

    // Locked edit
    const locked = applyCommand(queued.state, { type: "LOCK_PLAN", side: "GUARDIAN" });
    expect(locked.error).toBeUndefined();
    const editAfterLock = applyCommand(locked.state, {
      type: "REMOVE_PLAY",
      side: "GUARDIAN",
      cardInstanceId: first.instanceId,
    });
    expect(editAfterLock.error).toBeTruthy();

    // Wrong phase
    const wrongPhase = applyCommand(locked.state, {
      type: "QUEUE_PLAY",
      side: "SHADOW",
      cardInstanceId: queued.state.players.SHADOW.hand[0]!.instanceId,
      lane: 0,
    });
    // Shadow is still in PLAN; use RESOLVE state instead
    const resolved = applyCommand(locked.state, { type: "PASS", side: "SHADOW" }).state;
    expect(resolved.phase).toBe("RESOLVE");
    const afterResolve = applyCommand(resolved, {
      type: "QUEUE_PLAY",
      side: "SHADOW",
      cardInstanceId: queued.state.players.SHADOW.hand[0]!.instanceId,
      lane: 0,
    });
    expect(afterResolve.error).toBeTruthy();
    void wrongPhase;
  });

  it("enforces lane capacity including occupants", () => {
    const state = baseState();
    addUnit(state, "GUARDIAN", 0, "TE-001");
    addUnit(state, "GUARDIAN", 0, "TE-001");
    addUnit(state, "GUARDIAN", 0, "TE-001");
    const hand = setHand(state, "GUARDIAN", ["TE-027", "TE-048"]);
    state.players.GUARDIAN.energy = 5;
    const ok = applyCommand(state, {
      type: "QUEUE_PLAY",
      side: "GUARDIAN",
      cardInstanceId: hand[0]!.instanceId,
      lane: 0,
    });
    expect(ok.error).toBeUndefined();
    const over = applyCommand(ok.state, {
      type: "QUEUE_PLAY",
      side: "GUARDIAN",
      cardInstanceId: hand[1]!.instanceId,
      lane: 0,
    });
    expect(over.error).toMatch(/capacity/);
  });

  it("supports undo and reorder before lock", () => {
    const state = baseState();
    const hand = setHand(state, "GUARDIAN", ["TE-027", "TE-048"]);
    state.players.GUARDIAN.energy = 5;
    let s = applyCommand(state, { type: "QUEUE_PLAY", side: "GUARDIAN", cardInstanceId: hand[0]!.instanceId, lane: 0 }).state;
    s = applyCommand(s, { type: "QUEUE_PLAY", side: "GUARDIAN", cardInstanceId: hand[1]!.instanceId, lane: 1 }).state;
    s = applyCommand(s, {
      type: "REORDER_PLAN",
      side: "GUARDIAN",
      cardInstanceIds: [hand[1]!.instanceId, hand[0]!.instanceId],
    }).state;
    expect(s.players.GUARDIAN.queue.map((q) => q.cardInstanceId)).toEqual([hand[1]!.instanceId, hand[0]!.instanceId]);
    s = applyCommand(s, { type: "REMOVE_PLAY", side: "GUARDIAN", cardInstanceId: hand[1]!.instanceId }).state;
    expect(s.players.GUARDIAN.queue).toHaveLength(1);
  });

  it("spends Energy once at commit and moves cards to pending reservations", () => {
    const state = baseState();
    const hand = setHand(state, "GUARDIAN", ["TE-027", "TE-048"]); // cost 1 + 1
    state.players.GUARDIAN.energy = 3;
    let s = applyCommand(state, { type: "QUEUE_PLAY", side: "GUARDIAN", cardInstanceId: hand[0]!.instanceId, lane: 0 }).state;
    s = applyCommand(s, { type: "QUEUE_PLAY", side: "GUARDIAN", cardInstanceId: hand[1]!.instanceId, lane: 0 }).state;
    const locked = applyCommand(s, { type: "LOCK_PLAN", side: "GUARDIAN" }).state;
    expect(locked.players.GUARDIAN.energy).toBe(1);
    expect(locked.players.GUARDIAN.hand).toHaveLength(0);
    expect(locked.players.GUARDIAN.pending).toHaveLength(2);
    expect(locked.players.GUARDIAN.locked).toBe(true);
    expect(locked.phase).toBe("PLAN");
  });
});

describe("resolution", () => {
  it("alternates queued plays starting with the initiative side", () => {
    const state = baseState({ initiative: "GUARDIAN" });
    const gHand = setHand(state, "GUARDIAN", ["TE-027", "TE-048"]);
    const sHand = setHand(state, "SHADOW", ["TE-027", "TE-048"]);
    state.players.GUARDIAN.energy = 5;
    state.players.SHADOW.energy = 5;
    let s = state;
    for (const [side, hand] of [["GUARDIAN", gHand], ["SHADOW", sHand]] as const) {
      s = applyCommand(s, { type: "QUEUE_PLAY", side, cardInstanceId: hand[0]!.instanceId, lane: 0 }).state;
      s = applyCommand(s, { type: "QUEUE_PLAY", side, cardInstanceId: hand[1]!.instanceId, lane: 1 }).state;
      s = applyCommand(s, { type: "LOCK_PLAN", side }).state;
    }
    expect(s.phase).toBe("RESOLVE");
    const actors: string[] = [];
    let guard = 0;
    while (s.players.GUARDIAN.pending.length > 0 || s.players.SHADOW.pending.length > 0) {
      const res = resolveNext(s);
      s = res.state;
      for (const e of eventsOfType(res.events, "CARD_DEPLOYED")) actors.push(e.actor as string);
      guard++;
      if (guard > 20) throw new Error("guard");
    }
    expect(actors).toEqual(["GUARDIAN", "SHADOW", "GUARDIAN", "SHADOW"]);
  });

  it("continues the remaining queue when one side is exhausted", () => {
    const state = baseState({ initiative: "GUARDIAN" });
    const gHand = setHand(state, "GUARDIAN", ["TE-027"]);
    const sHand = setHand(state, "SHADOW", ["TE-027", "TE-048"]);
    state.players.GUARDIAN.energy = 5;
    state.players.SHADOW.energy = 5;
    let s = state;
    s = applyCommand(s, { type: "QUEUE_PLAY", side: "GUARDIAN", cardInstanceId: gHand[0]!.instanceId, lane: 0 }).state;
    s = applyCommand(s, { type: "QUEUE_PLAY", side: "SHADOW", cardInstanceId: sHand[0]!.instanceId, lane: 0 }).state;
    s = applyCommand(s, { type: "QUEUE_PLAY", side: "SHADOW", cardInstanceId: sHand[1]!.instanceId, lane: 1 }).state;
    s = applyCommand(s, { type: "LOCK_PLAN", side: "GUARDIAN" }).state;
    s = applyCommand(s, { type: "LOCK_PLAN", side: "SHADOW" }).state;
    const actors: string[] = [];
    while (s.players.GUARDIAN.pending.length > 0 || s.players.SHADOW.pending.length > 0) {
      const res = resolveNext(s);
      s = res.state;
      for (const e of eventsOfType(res.events, "CARD_DEPLOYED")) actors.push(e.actor as string);
    }
    expect(actors).toEqual(["GUARDIAN", "SHADOW", "SHADOW"]);
  });
});

describe("scoring and victory", () => {
  it("scores lanes by surviving HP sums, ignores Attack, and keeps equal lanes neutral", () => {
    const state = baseState({ locations: ["TE-L01", "TE-L02", "TE-L03"] });
    // Lane 0 (TE-L01, no final bonus): Guardian TE-037 (4 ATK / 8 HP) claims the
    // lane on HP even though Shadow's TE-044 (6 ATK / 7 HP) has higher Attack.
    addUnit(state, "GUARDIAN", 0, "TE-037");
    addUnit(state, "SHADOW", 0, "TE-044");
    // Lane 1 (TE-L02 still concealed -> no bonus): HP 4+4=8 vs 4.
    addUnit(state, "GUARDIAN", 1, "TE-005"); // 1/4
    addUnit(state, "GUARDIAN", 1, "TE-005"); // 1/4
    addUnit(state, "SHADOW", 1, "TE-021"); // 3/4
    // Lane 2: equal HP -> neutral.
    addUnit(state, "GUARDIAN", 2, "TE-024"); // 1/3
    addUnit(state, "SHADOW", 2, "TE-024"); // 1/3

    const result = resolveFinalScores(state);
    expect(result.lanes[0].guardianBaseScore).toBe(8);
    expect(result.lanes[0].shadowBaseScore).toBe(7);
    expect(result.lanes[0].claimedBy).toBe("GUARDIAN");
    expect(result.lanes[1].claimedBy).toBe("GUARDIAN");
    expect(result.lanes[2].claimedBy).toBe("NEUTRAL");
    expect(result.winner).toBe("GUARDIAN");
    expect(result.claimed).toEqual({ GUARDIAN: 2, SHADOW: 0 });
  });

  it("awards a 1-0 win with two neutral lanes and a draw on equal claims", () => {
    const state = baseState({ locations: ["TE-L01", "TE-L02", "TE-L03"] });
    addUnit(state, "SHADOW", 1, "TE-040"); // shadow wins lane 1 only
    const result = resolveFinalScores(state);
    expect(result.lanes[0].claimedBy).toBe("NEUTRAL");
    expect(result.lanes[1].claimedBy).toBe("SHADOW");
    expect(result.lanes[2].claimedBy).toBe("NEUTRAL");
    expect(result.winner).toBe("SHADOW");

    // Equal claims: Guardian wins lane 0, Shadow wins lane 1, lane 2 neutral.
    const drawState = baseState({ locations: ["TE-L01", "TE-L02", "TE-L03"] });
    addUnit(drawState, "GUARDIAN", 0, "TE-040");
    addUnit(drawState, "SHADOW", 1, "TE-040");
    const draw = resolveFinalScores(drawState);
    expect(draw.claimed).toEqual({ GUARDIAN: 1, SHADOW: 1 });
    expect(draw.winner).toBe("DRAW");
  });

  it("resolves final-turn location HP bonuses before scoring without mutating card Attack", () => {
    // Shonar Teer (end of turn 6): oldest Echo gains +1 max/current HP per empty
    // friendly slot (max +3). Real HP changes, so score = surviving current HP.
    let state = baseState({ locations: ["TE-L02", "TE-L01", "TE-L03"] });
    state.turn = 6;
    const gOldest = addUnit(state, "GUARDIAN", 0, "TE-040"); // 4 ATK / 5 HP, deployed first
    addUnit(state, "SHADOW", 0, "TE-040"); // 5 HP, Shadow's oldest
    addUnit(state, "SHADOW", 0, "TE-048"); // 1/1, newer — not buffed
    state = forceEndTurn(state).state;
    // Guardian: 5 + 3 (3 empty slots) = 8. Shadow: oldest 5 + 3 = 8, token 1 -> 9.
    expect(u(state, gOldest).maxHp).toBe(8);
    expect(u(state, gOldest).hp).toBe(8);
    expect(laneHpTotalOf(state, "GUARDIAN", 0)).toBe(8);
    // Shadow: 2 units -> 2 empty slots -> +2 (not +3). Oldest 5+2=7, token 1 -> total 8.
    expect(laneHpTotalOf(state, "SHADOW", 0)).toBe(8);
    const result = resolveFinalScores(state);
    // Guardian 8 vs Shadow 8: equal -> neutral (no tiebreaks in §9).
    expect(result.lanes[0].claimedBy).toBe("NEUTRAL");
    // Attack was not mutated by the location effect:
    expect(u(state, gOldest).attack).toBe(4);
  });

  it("handles concession as an immediate loss for the conceding side", () => {
    const state = baseState();
    const res = applyCommand(state, { type: "CONCEDE", side: "GUARDIAN" });
    expect(res.error).toBeUndefined();
    expect(res.state.phase).toBe("FINISHED");
    expect(res.state.result?.winner).toBe("SHADOW");
    expect(res.state.result?.reason).toBe("CONCESSION");
    expect(eventsOfType(res.events, "MATCH_FINISHED")).toHaveLength(1);
  });

  it("reports current lane scores as surviving HP sums", () => {
    const state = baseState();
    addUnit(state, "GUARDIAN", 0, "TE-040"); // 5 HP
    addUnit(state, "SHADOW", 0, "TE-024"); // 3 HP
    const scores = getLaneScores(state);
    expect(scores.GUARDIAN[0]).toBe(5);
    expect(scores.SHADOW[0]).toBe(3);
  });
});

describe("privacy and projection", () => {
  it("redacts opponent hand IDs, deck order, pending queue and unrevealed locations", () => {
    const state = baseState();
    const hand = setHand(state, "GUARDIAN", ["TE-027", "TE-048"]);
    state.players.GUARDIAN.energy = 3;
    const queued = applyCommand(state, {
      type: "QUEUE_PLAY",
      side: "GUARDIAN",
      cardInstanceId: hand[0]!.instanceId,
      lane: 0,
    }).state;
    const locked = applyCommand(queued, { type: "LOCK_PLAN", side: "GUARDIAN" }).state;

    const view = getPlayerView(locked, "SHADOW");
    expect(view.handCount.GUARDIAN).toBe(1);
    expect(view.hand).toHaveLength(4); // only own hand
    expect(view.ownQueue).toEqual([]);
    expect(view.pendingCount.GUARDIAN).toBe(1);
    // No seed leaked
    expect("seed" in (view as unknown as Record<string, unknown>)).toBe(false);
    // Unrevealed lanes hide identity
    expect(view.lanes[1].location.definitionId).toBeNull();
    expect(view.lanes[2].location.definitionId).toBeNull();
    // Revealed lane shows identity
    expect(view.lanes[0].location.definitionId).toBe("TE-L01");
  });

  it("own view exposes own hand and own locked queue", () => {
    const state = baseState();
    const hand = setHand(state, "GUARDIAN", ["TE-027"]);
    state.players.GUARDIAN.energy = 2;
    const queued = applyCommand(state, {
      type: "QUEUE_PLAY",
      side: "GUARDIAN",
      cardInstanceId: hand[0]!.instanceId,
      lane: 0,
    }).state;
    const view = getPlayerView(queued, "GUARDIAN");
    expect(view.hand.map((h) => h.definitionId)).toEqual(["TE-027"]);
    expect(view.ownQueue).toEqual([{ cardInstanceId: hand[0]!.instanceId, lane: 0 }]);
  });
});

describe("full match", () => {
  it("runs complete six-turn bot matches without React and terminates deterministically", () => {
    const a = simulateMatch(123, { guardianPolicy: "random", shadowPolicy: "random" });
    const b = simulateMatch(123, { guardianPolicy: "random", shadowPolicy: "random" });
    expect(a.error).toBeUndefined();
    expect(a.finalState.phase).toBe("FINISHED");
    expect(a.turnsPlayed).toBe(6);
    expect(a.finalState.result).not.toBeNull();
    expect(a.events.map((e) => `${e.id}:${e.type}`)).toEqual(b.events.map((e) => `${e.id}:${e.type}`));
    expect(a.finalState).toEqual(b.finalState);
  });

  it("runs a Normal-vs-Normal match to completion", () => {
    const res = simulateMatch(777, { guardianPolicy: "normal", shadowPolicy: "normal" });
    expect(res.error).toBeUndefined();
    expect(res.finalState.phase).toBe("FINISHED");
    expect(res.turnsPlayed).toBe(6);
  });

  it("a new match resets state and flags", () => {
    const first = baseState({ seed: 5 });
    addUnit(first, "GUARDIAN", 0, "TE-047");
    const second = baseState({ seed: 5 });
    expect(second.lanes[0].units.GUARDIAN.every((u) => u === null)).toBe(true);
    expect(second.players.GUARDIAN.energy).toBe(1);
  });
});
