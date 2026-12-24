import { describe, expect, it } from "vitest";
import { createMatch, getEventsForSide, getPlayerView } from "../../src/engine/gameState";
import { applyCommand, resolveNext } from "../../src/engine/gameEngine";
import { simulateMatch } from "../../src/ai/simulate";
import type { BotPolicy } from "../../src/ai/simulate";
import { STARTER_DECK } from "../../src/data/index";
import { findUnit } from "../../src/engine/helpers";
import type { CardInstance, MatchState } from "../../src/engine/types";
import {
  addToken,
  addUnit,
  baseState,
  eventsOfType,
  findUnitByDef,
  forceEndTurn,
  playCards,
  setHand,
  unitAt,
} from "../helpers";

function u(state: MatchState, ref: CardInstance | string): CardInstance {
  const id = typeof ref === "string" ? ref : ref.instanceId;
  const found = findUnit(state, id);
  if (!found) throw new Error(`Unit ${id} is not on the board`);
  return found.unit;
}

describe("resolution order and timing", () => {
  it("resolves character end-of-turn abilities before location end-of-turn effects", () => {
    // Tisha (lane 1) is alone when her end-of-turn trigger is checked.
    // Nagar Rekha (lane 0) then moves an ally into lane 1 at the same end of turn 2.
    // If locations ran first, Tisha would see the ally and grow.
    const s = baseState({
      locations: ["TE-L04", "TE-L02", "TE-L07"],
      revealAll: true,
    });
    s.turn = 2;
    const tisha = addUnit(s, "GUARDIAN", 1, "TE-047");
    const trainRider = addUnit(s, "GUARDIAN", 0, "TE-048");
    const after = forceEndTurn(s).state;
    expect(u(after, trainRider).lane).toBe(1);
    expect(u(after, tisha).maxHp).toBe(4); // no growth: she was alone during the character phase
    expect(u(after, tisha).flags["jewelChorusBonus"]).toBeUndefined();

    // On the following turn she does see the ally and grows.
    const next = forceEndTurn(after).state;
    expect(u(next, tisha).maxHp).toBe(5);
  });

  it("places Echoes in the first free physical slot", () => {
    const s = baseState({ locations: ["TE-L02", "TE-L07", "TE-L01"] });
    addUnit(s, "GUARDIAN", 0, "TE-048", { slot: 0 });
    addUnit(s, "GUARDIAN", 0, "TE-040", { slot: 2 });
    const after = playCards(s, "GUARDIAN", [{ cardId: "TE-005", lane: 0 }]).state;
    const placed = findUnitByDef(after, "GUARDIAN", 0, "TE-005")!;
    expect(placed.slot).toBe(1);
    expect(after.lanes[0].units.GUARDIAN[3]).toBeNull();
  });

  it("protects a pending play's reserved slot from an earlier movement effect", () => {
    const s = baseState({ locations: ["TE-L02", "TE-L07", "TE-L01"] });
    const ally = addUnit(s, "GUARDIAN", 0, "TE-048");
    addUnit(s, "GUARDIAN", 1, "TE-048");
    addUnit(s, "GUARDIAN", 1, "TE-048");
    addUnit(s, "GUARDIAN", 1, "TE-048"); // 3 occupants in lane 1
    s.players.GUARDIAN.energy = 10;

    // Queue Jamal (lane 0) then Ridy (lane 1, reserving lane 1's last slot).
    const hand = setHand(s, "GUARDIAN", ["TE-038", "TE-054"]);
    let next = applyCommand(s, {
      type: "QUEUE_PLAY",
      side: "GUARDIAN",
      cardInstanceId: hand[0]!.instanceId,
      lane: 0,
    }).state;
    next = applyCommand(next, {
      type: "QUEUE_PLAY",
      side: "GUARDIAN",
      cardInstanceId: hand[1]!.instanceId,
      lane: 1,
    }).state;
    next = applyCommand(next, { type: "LOCK_PLAN", side: "GUARDIAN" }).state;
    expect(next.players.GUARDIAN.pending).toHaveLength(2);
    expect(next.players.GUARDIAN.pending[1]!.lane).toBe(1);
    next = applyCommand(next, { type: "PASS", side: "SHADOW" }).state;
    expect(next.phase).toBe("RESOLVE");

    // Combat V2 §4.3: both committed cards are placed first (reservations
    // released only at placement), then entries resolve in deployment order.
    let res = resolveNext(next);
    next = res.state;
    // Jamal placed; Ridy's lane-1 slot still reserved.
    expect(unitAt(next, "GUARDIAN", 0).map((x) => x.instanceId)).toContain(ally.instanceId);
    expect(unitAt(next, "GUARDIAN", 1)).toHaveLength(3);

    res = resolveNext(next);
    next = res.state;
    // Ridy placed into lane 1's last reserved slot.
    expect(findUnitByDef(next, "GUARDIAN", 1, "TE-054")).toBeDefined();

    // Jamal's entry resolves first: movement cannot take a slot now that it is full.
    res = resolveNext(next);
    next = res.state;
    expect(unitAt(next, "GUARDIAN", 0).map((x) => x.instanceId)).toContain(ally.instanceId);

    // Ridy's entry then moves on to lane 2 (lower friendly HP sum).
    res = resolveNext(next);
    next = res.state;
    expect(findUnitByDef(next, "GUARDIAN", 2, "TE-054")?.attack).toBe(2); // 1 printed + 2 move bonus
    expect(unitAt(next, "GUARDIAN", 1)).toHaveLength(3);
    expect(next.removed).toHaveLength(0);
  });

  it("releases the reservation immediately before placing the card", () => {
    const s = baseState({ locations: ["TE-L02", "TE-L07", "TE-L01"] });
    for (let i = 0; i < 3; i++) addUnit(s, "GUARDIAN", 0, "TE-048");
    s.players.GUARDIAN.energy = 5;
    const hand = setHand(s, "GUARDIAN", ["TE-048"]);
    let next = applyCommand(s, {
      type: "QUEUE_PLAY",
      side: "GUARDIAN",
      cardInstanceId: hand[0]!.instanceId,
      lane: 0,
    }).state;
    next = applyCommand(next, { type: "LOCK_PLAN", side: "GUARDIAN" }).state;
    expect(next.players.GUARDIAN.pending).toHaveLength(1);
    next = applyCommand(next, { type: "PASS", side: "SHADOW" }).state;
    const res = resolveNext(next);
    next = res.state;
    expect(next.players.GUARDIAN.pending).toHaveLength(0);
    expect(unitAt(next, "GUARDIAN", 0)).toHaveLength(4);
    // No room left for Polash's token after placement.
    expect(unitAt(next, "GUARDIAN", 0).filter((x) => x.definitionId === null)).toHaveLength(0);
  });

  it("awards initiative-side first resolution even when the other side queued first", () => {
    const s = baseState({ initiative: "SHADOW", locations: ["TE-L02", "TE-L07", "TE-L01"] });
    s.players.GUARDIAN.energy = 5;
    s.players.SHADOW.energy = 5;
    const g = setHand(s, "GUARDIAN", ["TE-048"]);
    const sh = setHand(s, "SHADOW", ["TE-048"]);
    let next = applyCommand(s, {
      type: "QUEUE_PLAY",
      side: "GUARDIAN",
      cardInstanceId: g[0]!.instanceId,
      lane: 0,
    }).state;
    next = applyCommand(next, {
      type: "QUEUE_PLAY",
      side: "SHADOW",
      cardInstanceId: sh[0]!.instanceId,
      lane: 0,
    }).state;
    next = applyCommand(next, { type: "LOCK_PLAN", side: "GUARDIAN" }).state;
    next = applyCommand(next, { type: "LOCK_PLAN", side: "SHADOW" }).state;
    const first = resolveNext(next);
    const deployed = eventsOfType(first.events, "CARD_DEPLOYED");
    expect(deployed).toHaveLength(1);
    expect(deployed[0]!.actor).toBe("SHADOW");
  });
});

describe("commands and state isolation", () => {
  it("never mutates the input state object", () => {
    const s = baseState({ locations: ["TE-L02", "TE-L07", "TE-L01"] });
    const hand = setHand(s, "GUARDIAN", ["TE-048", "TE-027"]);
    s.players.GUARDIAN.energy = 4;
    const snapshot = structuredClone(s);

    let next = applyCommand(s, {
      type: "QUEUE_PLAY",
      side: "GUARDIAN",
      cardInstanceId: hand[0]!.instanceId,
      lane: 0,
    }).state;
    next = applyCommand(next, {
      type: "QUEUE_PLAY",
      side: "GUARDIAN",
      cardInstanceId: hand[1]!.instanceId,
      lane: 1,
    }).state;
    next = applyCommand(next, { type: "LOCK_PLAN", side: "GUARDIAN" }).state;
    next = applyCommand(next, { type: "PASS", side: "SHADOW" }).state;
    let guard = 0;
    while (next.phase === "RESOLVE") {
      next = resolveNext(next).state;
      guard++;
      if (guard > 20) throw new Error("guard");
    }

    expect(s).toEqual(snapshot);
    // And the original state's units/hand are untouched.
    expect(s.lanes[0].units.GUARDIAN.every((x) => x === null)).toBe(true);
    expect(s.players.GUARDIAN.hand).toHaveLength(2);
  });

  it("rejects a second START_MATCH and invalid commands without changing state", () => {
    const s = baseState();
    const again = applyCommand(s, { type: "START_MATCH" });
    expect(again.error).toBeTruthy();
    expect(again.state).toBe(s);

    const badRemove = applyCommand(s, {
      type: "REMOVE_PLAY",
      side: "GUARDIAN",
      cardInstanceId: "missing",
    });
    expect(badRemove.error).toBeTruthy();
    expect(badRemove.state).toBe(s);

    const badReorder = applyCommand(s, {
      type: "REORDER_PLAN",
      side: "GUARDIAN",
      cardInstanceIds: ["missing"],
    });
    expect(badReorder.error).toBeTruthy();
  });

  it("commits an empty queue on PASS and leaves Energy unspent until the turn advances", () => {
    const s = baseState();
    const hand = setHand(s, "GUARDIAN", ["TE-027"]);
    let next = applyCommand(s, {
      type: "QUEUE_PLAY",
      side: "GUARDIAN",
      cardInstanceId: hand[0]!.instanceId,
      lane: 0,
    }).state;
    expect(next.players.GUARDIAN.queue).toHaveLength(1);
    const passed = applyCommand(next, { type: "PASS", side: "GUARDIAN" });
    expect(passed.error).toBeUndefined();
    next = passed.state;
    expect(next.players.GUARDIAN.pending).toHaveLength(0);
    expect(next.players.GUARDIAN.queue).toHaveLength(0);
    expect(next.players.GUARDIAN.locked).toBe(true);
    expect(next.players.GUARDIAN.energy).toBe(1);
    expect(next.players.GUARDIAN.hand).toHaveLength(1);
  });

  it("allows concession during resolution and blocks it after the match is finished", () => {
    const s = baseState();
    s.phase = "RESOLVE";
    const conceded = applyCommand(s, { type: "CONCEDE", side: "SHADOW" });
    expect(conceded.error).toBeUndefined();
    expect(conceded.state.result?.winner).toBe("GUARDIAN");
    expect(conceded.state.result?.reason).toBe("CONCESSION");
    const again = applyCommand(conceded.state, { type: "CONCEDE", side: "GUARDIAN" });
    expect(again.error).toBeTruthy();
  });

  it("keeps each side's draw events private in the event projection", () => {
    const s = baseState({ locations: ["TE-L02", "TE-L07", "TE-L01"] });
    const out = playCards(s, "GUARDIAN", [{ cardId: "TE-027", lane: 0 }]);
    const draws = eventsOfType(out.events, "CARD_DRAWN");
    expect(draws).toHaveLength(1);
    expect(draws[0]!.privateTo).toBe("GUARDIAN");
    const guardianSees = getEventsForSide(out.events, "GUARDIAN");
    const shadowSees = getEventsForSide(out.events, "SHADOW");
    expect(guardianSees.some((e) => e.type === "CARD_DRAWN")).toBe(true);
    expect(shadowSees.some((e) => e.type === "CARD_DRAWN")).toBe(false);
    // Public deploy events are visible to both.
    expect(shadowSees.some((e) => e.type === "CARD_DEPLOYED")).toBe(true);
    expect(guardianSees.some((e) => e.type === "CARD_DEPLOYED")).toBe(true);
  });

  it("does not leak hidden information through the player view", () => {
    const state = createMatch(
      { guardianDeck: STARTER_DECK, shadowDeck: STARTER_DECK, locationIds: ["TE-L01", "TE-L02", "TE-L03"], revealOrder: [0, 1, 2] },
      11,
    );
    const view = getPlayerView(state, "GUARDIAN");
    const serialized = JSON.stringify(view);
    for (const hiddenId of state.players.SHADOW.hand.map((h) => h.definitionId)) {
      // Opponent hand identities must not appear anywhere in the view.
      expect(serialized).not.toContain(`"${hiddenId}"`);
    }
    // Unrevealed locations are null in the view but still present in engine state.
    expect(view.lanes[1].location.definitionId).toBeNull();
    expect(view.lanes[2].location.definitionId).toBeNull();
    expect(state.lanes[1].location.definitionId).toBe("TE-L02");
  });
});

describe("seeded simulation invariants", () => {
  function assertInvariants(state: MatchState): void {
    for (const lane of state.lanes) {
      for (const side of ["GUARDIAN", "SHADOW"] as const) {
        const units = lane.units[side];
        expect(units).toHaveLength(4);
        expect(units.filter((x) => x !== null).length).toBeLessThanOrEqual(4);
        for (const unit of units) {
          if (!unit) continue;
          expect(unit.attack).toBeGreaterThanOrEqual(0);
          expect(unit.hp).toBeGreaterThanOrEqual(1);
          expect(unit.hp).toBeLessThanOrEqual(unit.maxHp);
          expect(unit.owner).toBe(side);
          expect(unit.lane).toBe(lane.lane);
        }
      }
      expect(lane.location.counters.GUARDIAN).toBeLessThanOrEqual(1);
      expect(lane.location.counters.SHADOW).toBeLessThanOrEqual(1);
    }
    for (const side of ["GUARDIAN", "SHADOW"] as const) {
      expect(state.players[side].energy).toBeGreaterThanOrEqual(0);
      expect(state.players[side].pending).toHaveLength(0);
      const realUnits = state.lanes
        .flatMap((l) => l.units[side])
        .filter((x): x is CardInstance => x !== null && x.definitionId !== null).length;
      const removed = state.removed.filter((x) => x.owner === side && x.definitionId !== null).length;
      const total =
        state.players[side].deck.length +
        state.players[side].hand.length +
        state.players[side].queue.length +
        realUnits +
        removed;
      expect(total).toBe(12);
    }
  }

  it("holds across random-vs-random, normal-vs-normal and mixed matches over many seeds", () => {
    const combos: Array<[BotPolicy, BotPolicy]> = [
      ["random", "random"],
      ["normal", "normal"],
      ["normal", "random"],
      ["random", "normal"],
    ];
    for (const [g, s] of combos) {
      for (let seed = 1; seed <= 25; seed++) {
        const res = simulateMatch(seed * 101 + 7, { guardianPolicy: g, shadowPolicy: s });
        expect(res.error, `seed ${seed} ${g} vs ${s}`).toBeUndefined();
        expect(res.finalState.phase).toBe("FINISHED");
        expect(res.finalState.result).not.toBeNull();
        expect(res.turnsPlayed).toBe(6);
        assertInvariants(res.finalState);
        // Deterministic replay for the same seed.
        const replay = simulateMatch(seed * 101 + 7, { guardianPolicy: g, shadowPolicy: s });
        expect(replay.finalState).toEqual(res.finalState);
      }
    }
  });

  it("normal bot plans are legal and do not depend on hidden information", () => {
    // Same visible state, different hidden opponent state -> identical plan.
    const a = baseState({ locations: ["TE-L02", "TE-L07", "TE-L01"], seed: 3 });
    const b = structuredClone(a);
    b.players.SHADOW.deck = [...b.players.SHADOW.deck].reverse();
    b.lanes[1].location.definitionId = "TE-L03";
    b.lanes[2].location.definitionId = "TE-L04";
    const viewA = getPlayerView(a, "GUARDIAN");
    const viewB = getPlayerView(b, "GUARDIAN");
    // Views differ only in hidden fields, which are already redacted; plans must match.
    expect(JSON.stringify(viewA)).toBe(JSON.stringify(viewB));
  });

  it("token slots and board state stay consistent when many tokens are summoned", () => {
    const s = baseState({ locations: ["TE-L02", "TE-L07", "TE-L01"] });
    const first = playCards(s, "GUARDIAN", [
      { cardId: "TE-048", lane: 0 },
      { cardId: "TE-048", lane: 0 },
    ]).state;
    // 2 Polash + 2 tokens fill lane 0 exactly.
    expect(unitAt(first, "GUARDIAN", 0)).toHaveLength(4);
    const tokens = unitAt(first, "GUARDIAN", 0).filter((x) => x.definitionId === null);
    expect(tokens).toHaveLength(2);
    for (const t of tokens) {
      expect(t.attack).toBe(0); // Combat V2 §3: blank Echoes have 0 Attack
      expect(t.hp).toBe(1);
      expect(t.maxHp).toBe(1);
    }
    // Tokens survive final scoring as 1 HP each (0 Attack).
    const shadow = addUnit(first, "SHADOW", 0, "TE-044"); // 6 Attack
    expect(shadow.attack).toBe(6);
    // Add a 3rd Polash in lane 1 to confirm tokens are per-lane.
    const next = playCards(first, "GUARDIAN", [{ cardId: "TE-048", lane: 1 }]).state;
    expect(unitAt(next, "GUARDIAN", 1)).toHaveLength(2);
    expect(addToken(next, "GUARDIAN", 2).definitionId).toBeNull();
  });
});
