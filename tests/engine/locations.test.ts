import { describe, expect, it } from "vitest";
import type { CardInstance, LaneIndex, MatchState } from "../../src/engine/types";
import { findUnit } from "../../src/engine/helpers";
import { createMatch } from "../../src/engine/gameState";
import { applyCommand } from "../../src/engine/gameEngine";
import { resolveFinalScores } from "../../src/engine/scoring";
import { STARTER_DECK } from "../../src/data/index";
import {
  addToken,
  addUnit,
  baseState,
  eventsOfType,
  findUnitByDef,
  forceEndTurn,
  passTurn,
  playCards,
  unitAt,
} from "../helpers";

/** All three lanes revealed with the given physical locations. */
function revealed(
  locations: [string, string, string],
  opts: Parameters<typeof baseState>[0] = {},
): MatchState {
  return baseState({ locations, revealAll: true, ...opts });
}

function u(state: MatchState, ref: CardInstance | string): CardInstance {
  const id = typeof ref === "string" ? ref : ref.instanceId;
  const found = findUnit(state, id);
  if (!found) throw new Error(`Unit ${id} is not on the board`);
  return found.unit;
}

function alive(state: MatchState, ref: CardInstance | string): boolean {
  const id = typeof ref === "string" ? ref : ref.instanceId;
  return findUnit(state, id) !== null;
}

function playOne(
  state: MatchState,
  side: "GUARDIAN" | "SHADOW",
  cardId: string,
  lane: LaneIndex,
): MatchState {
  return playCards(state, side, [{ cardId, lane }]).state;
}

/* ================================================================== */
/* End-of-turn and passive locations                                   */
/* ================================================================== */

describe("TE-L01 Bonchhaya — Forest Sanctuary", () => {
  it("heals each side's most injured surviving Echo here by 1 HP at end of turn", () => {
    let s = revealed(["TE-L01", "TE-L02", "TE-L07"]);
    const gMost = addUnit(s, "GUARDIAN", 0, "TE-040", { hp: 1 }); // missing 4
    const gLess = addUnit(s, "GUARDIAN", 0, "TE-048", { hp: 1 }); // missing 1
    const gFull = addUnit(s, "GUARDIAN", 0, "TE-005"); // full 2/4
    const sMost = addUnit(s, "SHADOW", 0, "TE-040", { hp: 2 }); // missing 3
    const sFull = addUnit(s, "SHADOW", 0, "TE-048"); // full 1/2
    const elsewhere = addUnit(s, "GUARDIAN", 1, "TE-040", { hp: 1 });

    s = forceEndTurn(s).state;

    expect(u(s, gMost).hp).toBe(2);
    expect(u(s, gLess).hp).toBe(1);
    expect(u(s, gFull).hp).toBe(4);
    expect(u(s, sMost).hp).toBe(3);
    expect(u(s, sFull).hp).toBe(2);
    expect(u(s, elsewhere).hp).toBe(1); // only Echoes at Bonchhaya are healed
  });

  it("heals again at the end of every turn, never above max HP", () => {
    let s = revealed(["TE-L01", "TE-L02", "TE-L07"]);
    const g = addUnit(s, "GUARDIAN", 0, "TE-040", { hp: 3 });
    s = forceEndTurn(s).state; // end of turn 1 -> 4
    expect(u(s, g).hp).toBe(4);
    s = forceEndTurn(s).state; // end of turn 2 -> 5
    expect(u(s, g).hp).toBe(5);
    s = forceEndTurn(s).state; // end of turn 3 -> capped at 5
    expect(u(s, g).hp).toBe(5);
  });
});

describe("TE-L08 Lal Durg — Fortress Ward", () => {
  it("reduces the first positive damage instance per side by 2, then stops applying", () => {
    let s = revealed(["TE-L08", "TE-L02", "TE-L07"]);
    const shadowBig = addUnit(s, "SHADOW", 0, "TE-040"); // 5/5
    const shadowSmall = addUnit(s, "SHADOW", 0, "TE-048"); // 1/2
    const guardian = addUnit(s, "GUARDIAN", 0, "TE-040");

    // Pritila deals 3 to highest-HP enemy (TE-040): reduced to 1.
    s = playOne(s, "GUARDIAN", "TE-004", 0);
    expect(u(s, shadowBig).hp).toBe(4);
    expect(s.lanes[0].location.counters.SHADOW).toBe(1);
    expect(s.lanes[0].location.counters.GUARDIAN).toBe(0);

    // Second instance for Shadow is unreduced: another Pritila hits TE-040 for 3.
    s = playOne(s, "GUARDIAN", "TE-004", 0);
    expect(u(s, shadowBig).hp).toBe(1);
    expect(u(s, shadowSmall).hp).toBe(2);

    // Guardian's own ward is separate: Shadow Pritila targets Guardian TE-040 -> 3-2=1.
    s = playOne(s, "SHADOW", "TE-004", 0);
    expect(u(s, guardian).hp).toBe(4);
    expect(s.lanes[0].location.counters.GUARDIAN).toBe(1);
  });

  it("consumes the ward even when the damage is fully reduced to zero", () => {
    let s = revealed(["TE-L08", "TE-L02", "TE-L07"]);
    const nishor = addUnit(s, "SHADOW", 0, "TE-042"); // 5/6
    // Shakiraan deals 2 -> reduced to 0: no HP loss, no Nishor reaction.
    s = playOne(s, "GUARDIAN", "TE-018", 0);
    expect(u(s, nishor).hp).toBe(6);
    expect(u(s, nishor).power).toBe(5);
    expect(u(s, nishor).flags["reactionUsed"]).toBeUndefined();
    expect(s.lanes[0].location.counters.SHADOW).toBe(1);

    // Next 2-damage instance is unreduced: hp 4, reaction triggers.
    s = playOne(s, "GUARDIAN", "TE-018", 0);
    expect(u(s, nishor).hp).toBe(4);
    expect(u(s, nishor).power).toBe(8);
  });

  it("is not consumed by Power reduction or non-damage effects", () => {
    let s = revealed(["TE-L08", "TE-L02", "TE-L07"]);
    const target = addUnit(s, "SHADOW", 0, "TE-040"); // 5/5
    // Moshar reduces Power by 2 but deals no damage.
    s = playOne(s, "GUARDIAN", "TE-024", 0);
    expect(u(s, target).power).toBe(3);
    expect(u(s, target).hp).toBe(5);
    expect(s.lanes[0].location.counters.SHADOW).toBe(0);

    // Ward still intact: Taskin's 4 damage becomes 2.
    s = playOne(s, "GUARDIAN", "TE-040", 0);
    expect(u(s, target).hp).toBe(3);
    expect(s.lanes[0].location.counters.SHADOW).toBe(1);
  });
});

describe("TE-L09 Bhashar Alok — Voice of Memory", () => {
  it("prevents all HP damage here while Power changes, healing and movement still work", () => {
    let s = revealed(["TE-L09", "TE-L02", "TE-L07"]);
    const fragile = addUnit(s, "SHADOW", 0, "TE-048"); // 1/2
    const ally = addUnit(s, "GUARDIAN", 0, "TE-040", { hp: 2 });

    // Taskin would kill the 2-HP Echo, but damage is prevented.
    const out = playCards(s, "GUARDIAN", [{ cardId: "TE-040", lane: 0 }]);
    s = out.state;
    expect(alive(s, fragile)).toBe(true);
    expect(u(s, fragile).hp).toBe(2);
    expect(eventsOfType(out.events, "DAMAGE_PREVENTED").length).toBeGreaterThanOrEqual(1);

    // Power reduction still works.
    s = playOne(s, "GUARDIAN", "TE-024", 0);
    expect(u(s, fragile).power).toBe(0);

    // Movement still works: Ridy moves out of Bhashar Alok into lane 1 (3rd Guardian fills slot 3, then leaves).
    s = playOne(s, "GUARDIAN", "TE-054", 0);
    expect(findUnitByDef(s, "GUARDIAN", 1, "TE-054")?.power).toBe(4);

    // Healing still works (Bonbibi heals other allies here).
    s = playOne(s, "GUARDIAN", "TE-001", 0);
    expect(u(s, ally).hp).toBe(4);
  });
});

/* ================================================================== */
/* Movement and play-trigger locations                                 */
/* ================================================================== */

describe("TE-L03 Padmar Dwar — Gate of Passage", () => {
  it("grants +2 Power to the first friendly Echo per side that successfully moves in", () => {
    let s = revealed(["TE-L02", "TE-L03", "TE-L07"]);
    // Direct deployment does not count and does not consume the counter.
    s = playOne(s, "GUARDIAN", "TE-048", 1);
    const direct = findUnitByDef(s, "GUARDIAN", 1, "TE-048")!;
    expect(direct.power).toBe(1);
    expect(s.lanes[1].location.counters.GUARDIAN).toBe(0);

    // Sabina played in lane 0 moves the oldest other ally (Polash) right into Padmar Dwar.
    s = playOne(s, "GUARDIAN", "TE-048", 0);
    s = playOne(s, "GUARDIAN", "TE-021", 0);
    const inLane1 = unitAt(s, "GUARDIAN", 1).filter((x) => x.definitionId === "TE-048");
    expect(inLane1).toHaveLength(2);
    const movedPolash = inLane1.find((x) => x.instanceId !== direct.instanceId)!;
    expect(movedPolash.power).toBe(3); // 1 -> moved in: +2 Gate of Passage
    expect(u(s, direct).power).toBe(1); // deployed directly, never moved
    expect(s.lanes[1].location.counters.GUARDIAN).toBe(1);

    // A second successful move in gives no bonus.
    s = playOne(s, "GUARDIAN", "TE-054", 0); // Ridy: lane 0 -> lane 1 (+2 Step of Light only)
    expect(findUnitByDef(s, "GUARDIAN", 1, "TE-054")!.power).toBe(4);
    expect(s.lanes[1].location.counters.GUARDIAN).toBe(1);

    // Shadow has its own counter.
    s = playOne(s, "SHADOW", "TE-048", 0);
    s = playOne(s, "SHADOW", "TE-021", 0);
    const shadowMoved = unitAt(s, "SHADOW", 1).find((x) => x.definitionId === "TE-048")!;
    expect(shadowMoved.power).toBe(3);
    expect(s.lanes[1].location.counters.SHADOW).toBe(1);
  });

  it("does not trigger when the move fails or when a unit leaves Padmar Dwar", () => {
    let s = revealed(["TE-L02", "TE-L03", "TE-L07"]);
    // Fill lane 1 so a move in fails.
    for (let i = 0; i < 4; i++) addUnit(s, "GUARDIAN", 1, "TE-048");
    s = playOne(s, "GUARDIAN", "TE-048", 0);
    s = playOne(s, "GUARDIAN", "TE-021", 0); // Sabina cannot move into a full lane
    expect(s.lanes[1].location.counters.GUARDIAN).toBe(0);

    // Moving out of Padmar Dwar gives no bonus.
    s = revealed(["TE-L02", "TE-L03", "TE-L07"]);
    addUnit(s, "GUARDIAN", 1, "TE-048");
    s = playOne(s, "GUARDIAN", "TE-054", 1); // Ridy moves 1 -> 0
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-054")!.power).toBe(4); // Step of Light only
    expect(s.lanes[1].location.counters.GUARDIAN).toBe(0);
  });
});

describe("TE-L10 Nouka Ghat — Ferry Blessing", () => {
  it("grants +1 Power at the destination to the first friendly Echo per side that moves out", () => {
    let s = revealed(["TE-L10", "TE-L02", "TE-L07"]);
    // Ridy (printed 2) played in lane 0 moves out to lane 1: +2 Step of Light, +1 Ferry Blessing.
    s = playOne(s, "GUARDIAN", "TE-054", 0);
    expect(findUnitByDef(s, "GUARDIAN", 1, "TE-054")!.power).toBe(5);
    expect(s.lanes[0].location.counters.GUARDIAN).toBe(1);

    // Second mover out gets no Ferry bonus: Nadir (3) moves 0 -> 1.
    s = playOne(s, "GUARDIAN", "TE-029", 0);
    expect(findUnitByDef(s, "GUARDIAN", 1, "TE-029")!.power).toBe(3);
    expect(s.lanes[0].location.counters.GUARDIAN).toBe(1);

    // Shadow's own counter is separate.
    s = playOne(s, "SHADOW", "TE-054", 0);
    expect(findUnitByDef(s, "SHADOW", 1, "TE-054")!.power).toBe(5);
    expect(s.lanes[0].location.counters.SHADOW).toBe(1);
    expect(s.lanes[0].location.counters.GUARDIAN).toBe(1);
  });

  it("does not consume the counter when the move fails", () => {
    let s = revealed(["TE-L10", "TE-L02", "TE-L07"]);
    for (let i = 0; i < 4; i++) addUnit(s, "GUARDIAN", 1, "TE-048");
    s = playOne(s, "GUARDIAN", "TE-054", 0); // destination full -> stays, no +2, no +1
    const ridy = findUnitByDef(s, "GUARDIAN", 0, "TE-054")!;
    expect(ridy.power).toBe(2);
    expect(s.lanes[0].location.counters.GUARDIAN).toBe(0);
  });

  it("resolves origin departure before destination arrival (Nouka Ghat into Padmar Dwar)", () => {
    let s = revealed(["TE-L10", "TE-L03", "TE-L07"]);
    const out = playCards(s, "GUARDIAN", [{ cardId: "TE-054", lane: 0 }]);
    s = out.state;
    const ridy = findUnitByDef(s, "GUARDIAN", 1, "TE-054")!;
    expect(ridy.power).toBe(7); // 2 + 1 ferry + 2 gate + 2 Step of Light
    const triggers = eventsOfType(out.events, "LOCATION_TRIGGERED").map(
      (e) => (e.data as { location?: string }).location,
    );
    expect(triggers).toEqual(["TE-L10", "TE-L03"]);
    expect(s.lanes[0].location.counters.GUARDIAN).toBe(1);
    expect(s.lanes[1].location.counters.GUARDIAN).toBe(1);
  });
});

describe("TE-L05 Jadubazar — One More Plate", () => {
  it("draws 1 after the entry ability of the first printed Energy 2 Echo each side plays here", () => {
    let s = revealed(["TE-L05", "TE-L02", "TE-L07"]);
    const deckBefore = s.players.GUARDIAN.deck.length;
    // Ridy (Energy 2) is played here, then moves to lane 1; the draw still happens.
    const out = playCards(s, "GUARDIAN", [{ cardId: "TE-054", lane: 0 }]);
    s = out.state;
    expect(findUnitByDef(s, "GUARDIAN", 1, "TE-054")!.power).toBe(4);
    expect(s.players.GUARDIAN.deck.length).toBe(deckBefore - 1);
    expect(s.lanes[0].location.counters.GUARDIAN).toBe(1);
    // Draw happens after the entry ability (move event precedes the location trigger).
    const moveIdx = out.events.findIndex((e) => e.type === "CHARACTER_MOVED");
    const triggerIdx = out.events.findIndex((e) => e.type === "LOCATION_TRIGGERED");
    expect(moveIdx).toBeGreaterThanOrEqual(0);
    expect(triggerIdx).toBeGreaterThan(moveIdx);

    // Rokeya (Energy 2) played here: her own draw happens, no second location draw.
    const deckBefore2 = s.players.GUARDIAN.deck.length;
    s = playOne(s, "GUARDIAN", "TE-005", 0);
    expect(s.players.GUARDIAN.deck.length).toBe(deckBefore2 - 1);
    expect(s.lanes[0].location.counters.GUARDIAN).toBe(1);
  });

  it("ignores other Energy costs and consumes the counter even when the deck is empty", () => {
    let s = revealed(["TE-L05", "TE-L02", "TE-L07"]);
    const deckBefore = s.players.GUARDIAN.deck.length;
    // Polash (Energy 1) does not qualify or consume the counter.
    s = playOne(s, "GUARDIAN", "TE-048", 0);
    expect(s.players.GUARDIAN.deck.length).toBe(deckBefore);
    expect(s.lanes[0].location.counters.GUARDIAN).toBe(0);

    // Empty deck: the qualifying play still consumes the counter and draws nothing.
    s.players.GUARDIAN.deck = [];
    s = playOne(s, "GUARDIAN", "TE-054", 0);
    expect(s.lanes[0].location.counters.GUARDIAN).toBe(1);
    expect(s.players.GUARDIAN.hand).toHaveLength(0);
  });

  it("does not trigger in a concealed lane and keeps per-side counters", () => {
    // Only lane 0 revealed; lane 1 concealed.
    const s = baseState({ locations: ["TE-L05", "TE-L02", "TE-L07"] });
    const deckBefore = s.players.GUARDIAN.deck.length;
    const hidden = playOne(s, "GUARDIAN", "TE-054", 1); // Ridy moves 1 -> 0 (concealed origin)
    expect(hidden.players.GUARDIAN.deck.length).toBe(deckBefore);
    expect(hidden.lanes[1].location.counters.GUARDIAN).toBe(0);

    // Shadow plays Ridy at the revealed Jadubazar: Shadow draws, Guardian counter untouched.
    const shadow = playOne(s, "SHADOW", "TE-054", 0);
    expect(shadow.players.SHADOW.deck.length).toBe(deckBefore - 1);
    expect(shadow.lanes[0].location.counters.SHADOW).toBe(1);
    expect(shadow.lanes[0].location.counters.GUARDIAN).toBe(0);
  });
});

describe("TE-L11 Nilmoti Dweep — Pearl Shield", () => {
  it("gives the first Energy 1-2 Echo per side played here +2 max/current HP before its entry ability", () => {
    let s = revealed(["TE-L11", "TE-L02", "TE-L07"]);
    // Rokeya (Energy 2, 2/4, draws 1): shield applies first, then her entry draw.
    const out = playCards(s, "GUARDIAN", [{ cardId: "TE-005", lane: 0 }]);
    s = out.state;
    const rokeya = findUnitByDef(s, "GUARDIAN", 0, "TE-005")!;
    expect(rokeya.maxHp).toBe(6);
    expect(rokeya.hp).toBe(6);
    expect(rokeya.power).toBe(2);
    expect(s.lanes[0].location.counters.GUARDIAN).toBe(1);
    const hpIdx = out.events.findIndex(
      (e) => e.type === "HP_CHANGED" && (e.data as { reason?: string })?.reason === "max-hp",
    );
    const abilityIdx = out.events.findIndex((e) => e.type === "ABILITY_TRIGGERED");
    expect(hpIdx).toBeGreaterThanOrEqual(0);
    expect(abilityIdx).toBeGreaterThan(hpIdx);

    // Second Energy 1-2 Echo here gets no shield.
    s = playOne(s, "GUARDIAN", "TE-048", 0);
    const polash = findUnitByDef(s, "GUARDIAN", 0, "TE-048")!;
    expect(polash.maxHp).toBe(2);
    expect(polash.hp).toBe(2);
    expect(s.lanes[0].location.counters.GUARDIAN).toBe(1);

    // Shadow's own shield is separate.
    s = playOne(s, "SHADOW", "TE-048", 0);
    const shadowPolash = findUnitByDef(s, "SHADOW", 0, "TE-048")!;
    expect(shadowPolash.maxHp).toBe(4);
    expect(shadowPolash.hp).toBe(4);
    expect(s.lanes[0].location.counters.SHADOW).toBe(1);
  });

  it("is not consumed by Energy 3+ Echoes played here", () => {
    let s = revealed(["TE-L11", "TE-L02", "TE-L07"]);
    s = playOne(s, "GUARDIAN", "TE-040", 0); // Energy 4
    const taskin = findUnitByDef(s, "GUARDIAN", 0, "TE-040")!;
    expect(taskin.maxHp).toBe(5);
    expect(taskin.hp).toBe(5);
    expect(s.lanes[0].location.counters.GUARDIAN).toBe(0);

    s = playOne(s, "GUARDIAN", "TE-048", 0); // Energy 1 -> shielded
    const polash = findUnitByDef(s, "GUARDIAN", 0, "TE-048")!;
    expect(polash.maxHp).toBe(4);
    expect(polash.hp).toBe(4);
    expect(s.lanes[0].location.counters.GUARDIAN).toBe(1);
  });
});

describe("TE-L15 Meghshikhor — Above the Clouds", () => {
  it("gives every printed Energy 5+ Echo played here +2 Power before its entry ability", () => {
    let s = revealed(["TE-L15", "TE-L02", "TE-L07"]);
    const out = playCards(s, "GUARDIAN", [{ cardId: "TE-001", lane: 0 }]);
    s = out.state;
    // Bonbibi 4 Power -> 6.
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-001")!.power).toBe(6);
    const powerIdx = out.events.findIndex(
      (e) => e.type === "POWER_CHANGED" && (e.data as { reason?: string })?.reason === "Above the Clouds",
    );
    const abilityIdx = out.events.findIndex((e) => e.type === "ABILITY_TRIGGERED");
    expect(powerIdx).toBeGreaterThanOrEqual(0);
    expect(abilityIdx).toBeGreaterThan(powerIdx);

    // Repeatable: Hamza (Energy 6, 7 Power) -> 9.
    s = playOne(s, "GUARDIAN", "TE-037", 0);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-037")!.power).toBe(9);

    // Energy 4 does not qualify.
    s = playOne(s, "GUARDIAN", "TE-040", 0);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-040")!.power).toBe(5);
  });

  it("applies before Chhayaraj's entry ability", () => {
    const s = revealed(["TE-L15", "TE-L02", "TE-L07"]);
    addUnit(s, "SHADOW", 0, "TE-044", { power: 10 });
    // Chhayaraj (6 Power, Energy 6): +2 -> 8, then copies enemy's 10 (not 10 + 2 = 12).
    const after = playOne(s, "GUARDIAN", "TE-002", 0);
    expect(findUnitByDef(after, "GUARDIAN", 0, "TE-002")!.power).toBe(10);
  });
});

/* ================================================================== */
/* End-of-turn timed locations                                         */
/* ================================================================== */

describe("TE-L04 Nagar Rekha — Last Train", () => {
  it("moves each side's oldest Echo here one lane right at end of turn 2, not at other times", () => {
    let s = revealed(["TE-L04", "TE-L02", "TE-L07"]);
    s.turn = 1;
    const gOldest = addUnit(s, "GUARDIAN", 0, "TE-048");
    const gNewer = addUnit(s, "GUARDIAN", 0, "TE-040");
    const sOldest = addUnit(s, "SHADOW", 0, "TE-040");
    const sNewer = addUnit(s, "SHADOW", 0, "TE-048");

    // End of turn 1: nothing moves.
    s = forceEndTurn(s).state;
    expect(u(s, gOldest).lane).toBe(0);
    expect(u(s, sOldest).lane).toBe(0);
    expect(s.turn).toBe(2);

    // End of turn 2: oldest per side moves to lane 1, newer stay.
    s = forceEndTurn(s).state;
    expect(u(s, gOldest).lane).toBe(1);
    expect(u(s, gNewer).lane).toBe(0);
    expect(u(s, sOldest).lane).toBe(1);
    expect(u(s, sNewer).lane).toBe(0);
    expect(s.turn).toBe(3);

    // End of turn 3: no second train (it already ran on turn 2).
    s = forceEndTurn(s).state;
    expect(u(s, gOldest).lane).toBe(1);
    expect(u(s, gNewer).lane).toBe(0);
  });

  it("moves to the left when it is the rightmost location and does not re-trigger entry abilities", () => {
    let s = revealed(["TE-L02", "TE-L07", "TE-L04"]);
    s.turn = 2;
    const gOldest = addUnit(s, "GUARDIAN", 2, "TE-048");
    const sOldest = addUnit(s, "SHADOW", 2, "TE-040");
    s = forceEndTurn(s).state;
    expect(u(s, gOldest).lane).toBe(1);
    expect(u(s, sOldest).lane).toBe(1);
    // Polash moved without summoning a token.
    expect(unitAt(s, "GUARDIAN", 1).filter((x) => x.definitionId === null)).toHaveLength(0);
    expect(unitAt(s, "GUARDIAN", 2)).toHaveLength(0);
  });

  it("does not move an Echo whose destination is full, and moves the other side independently", () => {
    let s = revealed(["TE-L04", "TE-L02", "TE-L07"]);
    s.turn = 2;
    const gOldest = addUnit(s, "GUARDIAN", 0, "TE-048");
    for (let i = 0; i < 4; i++) addUnit(s, "GUARDIAN", 1, "TE-048"); // Guardian lane 1 full
    const sOldest = addUnit(s, "SHADOW", 0, "TE-040");
    s = forceEndTurn(s).state;
    expect(u(s, gOldest).lane).toBe(0); // blocked, stays
    expect(u(s, sOldest).lane).toBe(1); // Shadow lane 1 has space
  });

  it("defers to end of turn 3 when revealed on turn 3", () => {
    let s = revealed(["TE-L04", "TE-L02", "TE-L07"]);
    s.lanes[0].location.revealTurn = 3;
    s.turn = 2;
    const g = addUnit(s, "GUARDIAN", 0, "TE-048");
    // End of turn 2: deferred (not revealed yet by turn 2).
    s = forceEndTurn(s).state;
    expect(u(s, g).lane).toBe(0);
    expect(s.turn).toBe(3);
    // End of turn 3: train runs.
    s = forceEndTurn(s).state;
    expect(u(s, g).lane).toBe(1);
  });

  it("triggers via the real reveal flow (revealed on turn 1 -> runs at end of turn 2)", () => {
    const match = createMatch(
      {
        guardianDeck: STARTER_DECK,
        shadowDeck: STARTER_DECK,
        locationIds: ["TE-L04", "TE-L02", "TE-L07"],
        revealOrder: [0, 1, 2],
      },
      1,
    );
    let s = applyCommand(match, { type: "START_MATCH" }).state;
    expect(s.lanes[0].location.revealed).toBe(true);
    expect(s.lanes[0].location.revealTurn).toBe(1);
    const g = addUnit(s, "GUARDIAN", 0, "TE-048");
    s = passTurn(s).state; // end of turn 1
    expect(u(s, g).lane).toBe(0);
    s = passTurn(s).state; // end of turn 2
    expect(u(s, g).lane).toBe(1);
  });
});

describe("TE-L13 Shobuj Bagan — First Harvest", () => {
  it("buffs each side's lowest-current-HP Echo here at end of turn 2", () => {
    let s = revealed(["TE-L13", "TE-L02", "TE-L07"]);
    s.turn = 2;
    const gLow = addUnit(s, "GUARDIAN", 0, "TE-048"); // 1/2 (lowest HP)
    const gHigh = addUnit(s, "GUARDIAN", 0, "TE-040"); // 5/5
    const sOnly = addUnit(s, "SHADOW", 0, "TE-044"); // 8/7
    s = forceEndTurn(s).state;
    expect(u(s, gLow).power).toBe(2);
    expect(u(s, gLow).maxHp).toBe(4);
    expect(u(s, gLow).hp).toBe(4);
    expect(u(s, gHigh).power).toBe(5);
    expect(u(s, sOnly).power).toBe(9);
    expect(u(s, sOnly).maxHp).toBe(9);
    expect(u(s, sOnly).hp).toBe(9);
    expect(s.turn).toBe(3);
  });

  it("breaks lowest-current-HP ties by oldest deployment and only triggers once", () => {
    let s = revealed(["TE-L13", "TE-L02", "TE-L07"]);
    s.turn = 2;
    const older = addUnit(s, "GUARDIAN", 0, "TE-040", { hp: 3 });
    const newer = addUnit(s, "GUARDIAN", 0, "TE-040", { hp: 3 });
    s = forceEndTurn(s).state; // end of turn 2
    expect(u(s, older).power).toBe(6);
    expect(u(s, older).maxHp).toBe(7);
    expect(u(s, older).hp).toBe(5);
    expect(u(s, newer).power).toBe(5);
    expect(u(s, newer).maxHp).toBe(5);
    // End of turn 3 (revealed on turn 1): no second harvest.
    s = forceEndTurn(s).state;
    expect(u(s, older).power).toBe(6);
    expect(u(s, newer).power).toBe(5);
  });

  it("defers to end of turn 3 when revealed on turn 3", () => {
    let s = revealed(["TE-L13", "TE-L02", "TE-L07"]);
    s.lanes[0].location.revealTurn = 3;
    s.turn = 2;
    const g = addUnit(s, "GUARDIAN", 0, "TE-048");
    s = forceEndTurn(s).state; // end of turn 2: deferred
    expect(u(s, g).power).toBe(1);
    s = forceEndTurn(s).state; // end of turn 3: triggers
    expect(u(s, g).power).toBe(2);
    expect(u(s, g).maxHp).toBe(4);
    expect(u(s, g).hp).toBe(4);
  });
});

describe("TE-L16 Dui Surjo — Twin Sun", () => {
  it("gives each side's oldest Echo here +1 Power at end of turn 2 and again at end of turn 5", () => {
    let s = revealed(["TE-L16", "TE-L02", "TE-L07"]);
    s.turn = 1;
    const gOld = addUnit(s, "GUARDIAN", 0, "TE-048");
    const gNew = addUnit(s, "GUARDIAN", 0, "TE-040");
    const sOnly = addUnit(s, "SHADOW", 0, "TE-040");

    s = forceEndTurn(s).state; // end of turn 1: nothing
    expect(u(s, gOld).power).toBe(1);
    expect(u(s, sOnly).power).toBe(5);

    s = forceEndTurn(s).state; // end of turn 2: pulse 1
    expect(u(s, gOld).power).toBe(2);
    expect(u(s, gNew).power).toBe(5);
    expect(u(s, sOnly).power).toBe(6);

    s = forceEndTurn(s).state; // end of turn 3: nothing
    s = forceEndTurn(s).state; // end of turn 4: nothing
    expect(u(s, gOld).power).toBe(2);
    expect(u(s, sOnly).power).toBe(6);
    expect(s.turn).toBe(5);

    s = forceEndTurn(s).state; // end of turn 5: pulse 2
    expect(u(s, gOld).power).toBe(3);
    expect(u(s, sOnly).power).toBe(7);
    expect(s.turn).toBe(6);

    // End of turn 6 (match end): no third pulse.
    s = forceEndTurn(s).state;
    expect(u(s, gOld).power).toBe(3);
    expect(u(s, sOnly).power).toBe(7);
    expect(s.phase).toBe("FINISHED");
  });

  it("pulses at end of turn 3 and turn 5 when revealed on turn 3", () => {
    let s = revealed(["TE-L16", "TE-L02", "TE-L07"]);
    s.lanes[0].location.revealTurn = 3;
    s.turn = 2;
    const g = addUnit(s, "GUARDIAN", 0, "TE-048");
    s = forceEndTurn(s).state; // end of turn 2: deferred
    expect(u(s, g).power).toBe(1);
    s = forceEndTurn(s).state; // end of turn 3: pulse 1
    expect(u(s, g).power).toBe(2);
    s = forceEndTurn(s).state; // end of turn 4
    s = forceEndTurn(s).state; // end of turn 5: pulse 2
    expect(u(s, g).power).toBe(3);
  });
});

describe("TE-L06 Bijoy Arena — Crowd Roar", () => {
  it("buffs the oldest Echo on each side at end of turn 4 when scores here are tied", () => {
    let s = revealed(["TE-L06", "TE-L02", "TE-L07"]);
    s.turn = 4;
    const gOld = addUnit(s, "GUARDIAN", 0, "TE-040"); // 5
    addUnit(s, "GUARDIAN", 0, "TE-048"); // 1 -> Guardian total 6
    const sOld = addUnit(s, "SHADOW", 0, "TE-040"); // 5
    addUnit(s, "SHADOW", 0, "TE-048"); // 1 -> Shadow total 6 (tied)
    s = forceEndTurn(s).state;
    expect(u(s, gOld).power).toBe(7);
    expect(u(s, sOld).power).toBe(7);
    expect(s.turn).toBe(5);
  });

  it("does not trigger when scores are not tied, when a side is empty, or on other turns", () => {
    // Not tied: 6 vs 8.
    let s = revealed(["TE-L06", "TE-L02", "TE-L07"]);
    s.turn = 4;
    const g = addUnit(s, "GUARDIAN", 0, "TE-040");
    addUnit(s, "GUARDIAN", 0, "TE-048");
    const sh = addUnit(s, "SHADOW", 0, "TE-044"); // 8
    s = forceEndTurn(s).state;
    expect(u(s, g).power).toBe(5);
    expect(u(s, sh).power).toBe(8);

    // Tied 0 vs 0 but Shadow has no Echo here.
    s = revealed(["TE-L06", "TE-L02", "TE-L07"]);
    s.turn = 4;
    const zero = addUnit(s, "GUARDIAN", 0, "TE-048", { power: 0 });
    s = forceEndTurn(s).state;
    expect(u(s, zero).power).toBe(0);

    // Turn 3: not yet.
    s = revealed(["TE-L06", "TE-L02", "TE-L07"]);
    s.turn = 3;
    const early = addUnit(s, "GUARDIAN", 0, "TE-040");
    addUnit(s, "SHADOW", 0, "TE-040");
    s = forceEndTurn(s).state;
    expect(u(s, early).power).toBe(5);
  });
});

describe("TE-L12 Neel Hrod — Lake of Renewal", () => {
  it("at end of turn 3 heals the most injured Echo of each side with an Echo here at each adjacent lane", () => {
    let s = revealed(["TE-L02", "TE-L12", "TE-L07"]);
    s.turn = 3;
    // Both sides have an Echo at Neel Hrod (lane 1).
    addUnit(s, "GUARDIAN", 1, "TE-048");
    addUnit(s, "SHADOW", 1, "TE-048");
    // Lane 0 Guardian: two wounded, missing 4 and missing 1 -> missing 4 healed by 2.
    const g0Most = addUnit(s, "GUARDIAN", 0, "TE-040", { hp: 1 });
    const g0Less = addUnit(s, "GUARDIAN", 0, "TE-048", { hp: 1 });
    // Lane 2 Guardian: wounded near max (3/4 -> heals only 1 due to cap).
    const g2 = addUnit(s, "GUARDIAN", 2, "TE-005", { hp: 3 });
    // Lane 0 Shadow: wounded.
    const s0 = addUnit(s, "SHADOW", 0, "TE-040", { hp: 2 });
    // Lane 2 Shadow: full health -> nothing.
    const s2 = addUnit(s, "SHADOW", 2, "TE-048");
    // Wounded Guardian at Neel Hrod itself is not healed by this location.
    const g1 = addUnit(s, "GUARDIAN", 1, "TE-040", { hp: 2 });

    s = forceEndTurn(s).state;
    expect(u(s, g0Most).hp).toBe(3);
    expect(u(s, g0Less).hp).toBe(1);
    expect(u(s, g2).hp).toBe(4);
    expect(u(s, s0).hp).toBe(4);
    expect(u(s, s2).hp).toBe(2);
    expect(u(s, g1).hp).toBe(2);
    expect(s.turn).toBe(4);
  });

  it("only heals for sides that have an Echo at Neel Hrod, and only at end of turn 3", () => {
    let s = revealed(["TE-L02", "TE-L12", "TE-L07"]);
    s.turn = 3;
    addUnit(s, "SHADOW", 1, "TE-048"); // only Shadow occupies Neel Hrod
    const g0 = addUnit(s, "GUARDIAN", 0, "TE-040", { hp: 1 });
    const s0 = addUnit(s, "SHADOW", 0, "TE-040", { hp: 1 });
    s = forceEndTurn(s).state;
    expect(u(s, g0).hp).toBe(1); // Guardian has no Echo at Neel Hrod
    expect(u(s, s0).hp).toBe(3); // Shadow does

    // Turn 4: nothing.
    s = revealed(["TE-L02", "TE-L12", "TE-L07"]);
    s.turn = 4;
    addUnit(s, "GUARDIAN", 1, "TE-048");
    const late = addUnit(s, "GUARDIAN", 0, "TE-040", { hp: 1 });
    s = forceEndTurn(s).state;
    expect(u(s, late).hp).toBe(1);
  });

  it("only affects lanes adjacent to Neel Hrod (edge lane touches one lane)", () => {
    let s = revealed(["TE-L12", "TE-L02", "TE-L07"]);
    s.turn = 3;
    addUnit(s, "GUARDIAN", 0, "TE-048"); // at Neel Hrod
    const lane1 = addUnit(s, "GUARDIAN", 1, "TE-040", { hp: 1 });
    const lane2 = addUnit(s, "GUARDIAN", 2, "TE-040", { hp: 1 }); // not adjacent to lane 0
    s = forceEndTurn(s).state;
    expect(u(s, lane1).hp).toBe(3);
    expect(u(s, lane2).hp).toBe(1);
  });
});

describe("TE-L14 Jolbon — Sinking Roots", () => {
  it("at end of turn 4 makes each side's highest-Power Echo here lose 1 Power per other friendly Echo here, up to 3", () => {
    let s = revealed(["TE-L14", "TE-L02", "TE-L07"]);
    s.turn = 4;
    // Guardian: 4 Echoes -> highest loses 3.
    const gTop = addUnit(s, "GUARDIAN", 0, "TE-044"); // 8
    addUnit(s, "GUARDIAN", 0, "TE-048");
    addUnit(s, "GUARDIAN", 0, "TE-048");
    addUnit(s, "GUARDIAN", 0, "TE-048");
    // Shadow: 2 Echoes -> highest loses 1.
    const sOldTop = addUnit(s, "SHADOW", 0, "TE-040"); // 5 (tie -> oldest)
    addUnit(s, "SHADOW", 0, "TE-040"); // 5
    s = forceEndTurn(s).state;
    expect(u(s, gTop).power).toBe(5);
    expect(u(s, sOldTop).power).toBe(4);
    expect(s.turn).toBe(5);
  });

  it("does nothing for a lone Echo, floors at 0 Power, and only triggers at end of turn 4", () => {
    // Lone Echoes: no other friendly Echo -> no reduction.
    let s = revealed(["TE-L14", "TE-L02", "TE-L07"]);
    s.turn = 4;
    const gLone = addUnit(s, "GUARDIAN", 0, "TE-044");
    const sLone = addUnit(s, "SHADOW", 0, "TE-044");
    s = forceEndTurn(s).state;
    expect(u(s, gLone).power).toBe(8);
    expect(u(s, sLone).power).toBe(8);

    // Floor at 0.
    s = revealed(["TE-L14", "TE-L02", "TE-L07"]);
    s.turn = 4;
    const weakTop = addUnit(s, "GUARDIAN", 0, "TE-048"); // 1
    addUnit(s, "GUARDIAN", 0, "TE-048");
    s = forceEndTurn(s).state;
    expect(u(s, weakTop).power).toBe(0);

    // Turn 3: nothing.
    s = revealed(["TE-L14", "TE-L02", "TE-L07"]);
    s.turn = 3;
    const early = addUnit(s, "GUARDIAN", 0, "TE-044");
    addUnit(s, "GUARDIAN", 0, "TE-048");
    s = forceEndTurn(s).state;
    expect(u(s, early).power).toBe(8);
  });

  it("selects the target from a common pre-effect snapshot", () => {
    // Both sides tied at 5 Power with two Echoes each; oldest loses exactly 1.
    const s = revealed(["TE-L14", "TE-L02", "TE-L07"]);
    s.turn = 4;
    const gOld = addUnit(s, "GUARDIAN", 0, "TE-040");
    const gNew = addUnit(s, "GUARDIAN", 0, "TE-040");
    s.lanes[0].units.GUARDIAN[0]!.power = 5;
    const after = forceEndTurn(s).state;
    expect(u(after, gOld).power).toBe(4);
    expect(u(after, gNew).power).toBe(5);
  });
});

describe("TE-L17 Shila Bihar — Ancient Harmony", () => {
  it("at end of turn 4 gives every Echo here at full current HP +1 Power, including tokens", () => {
    let s = revealed(["TE-L17", "TE-L02", "TE-L07"]);
    s.turn = 4;
    const gFull = addUnit(s, "GUARDIAN", 0, "TE-040"); // 5/5
    const gWounded = addUnit(s, "GUARDIAN", 0, "TE-048", { hp: 1 }); // 1/2
    const sFull = addUnit(s, "SHADOW", 0, "TE-005"); // 2/4
    const sWounded = addUnit(s, "SHADOW", 0, "TE-040", { hp: 4 }); // 5/5
    const token = addToken(s, "GUARDIAN", 0); // 1/1 full
    s = forceEndTurn(s).state;
    expect(u(s, gFull).power).toBe(6);
    expect(u(s, gWounded).power).toBe(1);
    expect(u(s, sFull).power).toBe(3);
    expect(u(s, sWounded).power).toBe(5);
    expect(u(s, token).power).toBe(2);
    expect(s.turn).toBe(5);
  });

  it("does not trigger on other turns", () => {
    let s = revealed(["TE-L17", "TE-L02", "TE-L07"]);
    s.turn = 3;
    const g = addUnit(s, "GUARDIAN", 0, "TE-040");
    s = forceEndTurn(s).state; // end of turn 3
    expect(u(s, g).power).toBe(5);
    s = forceEndTurn(s).state; // end of turn 4 (turn is now 4)
    expect(u(s, g).power).toBe(6);
  });
});

describe("TE-L18 Shomudro Bandar — Supply Convoy", () => {
  it("at end of turn 4 gives each side with 2+ Echoes here +1 Energy on turn 5 only", () => {
    let s = revealed(["TE-L18", "TE-L02", "TE-L07"]);
    s.turn = 4;
    addUnit(s, "GUARDIAN", 0, "TE-048");
    const gToken = addToken(s, "GUARDIAN", 0); // tokens count as surviving Echoes
    addUnit(s, "SHADOW", 0, "TE-048"); // only one Shadow Echo
    s = forceEndTurn(s).state;
    expect(s.turn).toBe(5);
    expect(s.players.GUARDIAN.energy).toBe(6); // 5 + 1 bonus
    expect(s.players.SHADOW.energy).toBe(5);
    expect(s.players.GUARDIAN.nextTurnBonusEnergy).toBe(0); // consumed
    expect(u(s, gToken).power).toBe(1);

    // Turn 6: no lingering bonus.
    s = forceEndTurn(s).state;
    expect(s.turn).toBe(6);
    expect(s.players.GUARDIAN.energy).toBe(6);
    expect(s.players.SHADOW.energy).toBe(6);
  });

  it("also rewards Shadow with 2+ Echoes and does nothing on other turns", () => {
    let s = revealed(["TE-L18", "TE-L02", "TE-L07"]);
    s.turn = 4;
    addUnit(s, "SHADOW", 0, "TE-048");
    addUnit(s, "SHADOW", 0, "TE-048");
    s = forceEndTurn(s).state;
    expect(s.players.SHADOW.energy).toBe(6);
    expect(s.players.GUARDIAN.energy).toBe(5);

    s = revealed(["TE-L18", "TE-L02", "TE-L07"]);
    s.turn = 3;
    addUnit(s, "GUARDIAN", 0, "TE-048");
    addUnit(s, "GUARDIAN", 0, "TE-048");
    s = forceEndTurn(s).state; // end of turn 3 -> turn 4
    expect(s.turn).toBe(4);
    expect(s.players.GUARDIAN.energy).toBe(4);
  });
});

/* ================================================================== */
/* Final-scoring locations                                             */
/* ================================================================== */

describe("TE-L02 Shonar Teer — Open Horizon", () => {
  it("at final scoring gives each side with at least one Echo here +1 per empty friendly slot", () => {
    const s = revealed(["TE-L02", "TE-L01", "TE-L07"]);
    // Guardian: 2 Echoes -> +2; Shadow: 4 Echoes -> +0.
    addUnit(s, "GUARDIAN", 0, "TE-040"); // 5
    addUnit(s, "GUARDIAN", 0, "TE-048"); // 1
    for (let i = 0; i < 4; i++) addUnit(s, "SHADOW", 0, "TE-048"); // 4
    let result = resolveFinalScores(s);
    expect(result.lanes[0].guardianBaseScore).toBe(6);
    expect(result.lanes[0].guardianBonus).toBe(2);
    expect(result.lanes[0].shadowBaseScore).toBe(4);
    expect(result.lanes[0].shadowBonus).toBe(0);
    expect(result.lanes[0].claimedBy).toBe("GUARDIAN");
    // Power itself is unchanged.
    expect(u(s, unitAt(s, "GUARDIAN", 0)[0]!).power).toBe(5);

    // Side with no Echo here gains no bonus.
    const empty = revealed(["TE-L02", "TE-L01", "TE-L07"]);
    addUnit(empty, "GUARDIAN", 0, "TE-048"); // 1 + 3 bonus = 4
    result = resolveFinalScores(empty);
    expect(result.lanes[0].guardianBonus).toBe(3);
    expect(result.lanes[0].shadowBonus).toBe(0);
    expect(result.lanes[0].shadowScore).toBe(0);
    expect(result.lanes[0].claimedBy).toBe("GUARDIAN");
  });
});

describe("TE-L07 Golap Durbar — Royal Assembly", () => {
  it("at final scoring gives +3 to a side whose surviving Echoes here have 3+ distinct printed Energy costs", () => {
    const s = revealed(["TE-L07", "TE-L01", "TE-L02"]);
    // Guardian costs 1, 2, 4 -> 3 distinct -> +3.
    addUnit(s, "GUARDIAN", 0, "TE-027"); // Energy 1
    addUnit(s, "GUARDIAN", 0, "TE-005"); // Energy 2
    addUnit(s, "GUARDIAN", 0, "TE-040"); // Energy 4
    // Shadow costs 1, 1, 2 + a token (no printed cost) -> only 2 distinct -> +0.
    addUnit(s, "SHADOW", 0, "TE-048");
    addUnit(s, "SHADOW", 0, "TE-048");
    addUnit(s, "SHADOW", 0, "TE-005");
    addToken(s, "SHADOW", 0);

    const result = resolveFinalScores(s);
    expect(result.lanes[0].guardianBonus).toBe(3);
    expect(result.lanes[0].shadowBonus).toBe(0);
    expect(result.lanes[0].guardianBaseScore).toBe(1 + 2 + 5);
    expect(result.lanes[0].guardianScore).toBe(1 + 2 + 5 + 3);
  });

  it("does not count duplicate costs or tokens toward the three distinct costs", () => {
    const s = revealed(["TE-L07", "TE-L01", "TE-L02"]);
    addUnit(s, "GUARDIAN", 0, "TE-027"); // Energy 1
    addUnit(s, "GUARDIAN", 0, "TE-005"); // Energy 2
    addToken(s, "GUARDIAN", 0); // no printed cost
    const result = resolveFinalScores(s);
    expect(result.lanes[0].guardianBonus).toBe(0);
  });

  it("unrevealed locations give no final bonus", () => {
    const s = baseState({ locations: ["TE-L07", "TE-L02", "TE-L01"] });
    s.lanes[0].location.revealed = false;
    s.lanes[1].location.revealed = false;
    addUnit(s, "GUARDIAN", 0, "TE-027");
    addUnit(s, "GUARDIAN", 0, "TE-005");
    addUnit(s, "GUARDIAN", 0, "TE-040");
    const result = resolveFinalScores(s);
    expect(result.lanes[0].guardianBonus).toBe(0);
  });
});

/* ================================================================== */
/* Combined progressive-reveal integration                             */
/* ================================================================== */

describe("progressive reveal integration", () => {
  it("runs deferred turn-2 events at end of turn 2 when revealed, and Dui Surjo's first pulse at end of turn 3", () => {
    const match = createMatch(
      {
        guardianDeck: STARTER_DECK,
        shadowDeck: STARTER_DECK,
        locationIds: ["TE-L04", "TE-L13", "TE-L16"],
        revealOrder: [0, 1, 2],
      },
      7,
    );
    let s = applyCommand(match, { type: "START_MATCH" }).state;
    // Turn 1: lane 0 (Nagar Rekha) revealed; lanes 1-2 concealed.
    expect(s.lanes[0].location.revealed).toBe(true);
    expect(s.lanes[1].location.revealed).toBe(false);

    const g0 = addUnit(s, "GUARDIAN", 0, "TE-048"); // will ride the train
    addUnit(s, "GUARDIAN", 0, "TE-040");
    const s0 = addUnit(s, "SHADOW", 0, "TE-040");
    const g1 = addUnit(s, "GUARDIAN", 1, "TE-048"); // pre-existing in Shobuj Bagan lane
    const s1 = addUnit(s, "SHADOW", 1, "TE-040");
    const g2 = addUnit(s, "GUARDIAN", 2, "TE-048"); // Dui Surjo lane
    const s2 = addUnit(s, "SHADOW", 2, "TE-040");

    // End of turn 1: nothing scheduled.
    s = passTurn(s).state;
    expect(s.turn).toBe(2);
    expect(s.lanes[1].location.revealed).toBe(true); // Shobuj Bagan revealed turn 2
    expect(u(s, g0).lane).toBe(0);
    expect(u(s, g1).power).toBe(1);

    // End of turn 2: Last Train moves oldest out of lane 0 into lane 1; then
    // First Harvest (revealed turn 2) buffs the lowest-current-HP Echo per side in lane 1.
    s = passTurn(s).state;
    expect(s.turn).toBe(3);
    expect(s.lanes[2].location.revealed).toBe(true); // Dui Surjo revealed turn 3
    expect(u(s, g0).lane).toBe(1);
    expect(u(s, s0).lane).toBe(1);
    // Guardian lane 1: g1 (seq 4, 1/2), moved g0 (seq 1, 1/2), Guardian TE-040 (5/5).
    // Lowest current HP tie (2 vs 2) -> oldest deployment sequence = moved g0 gets +1 Power, +2 max/current HP.
    expect(u(s, g0).power).toBe(2);
    expect(u(s, g0).maxHp).toBe(4);
    expect(u(s, g0).hp).toBe(4);
    expect(u(s, g1).power).toBe(1);
    expect(u(s, g1).hp).toBe(2);
    // Shadow lane 1: s1 (seq 5, 5/5) + moved s0 (seq 3, 5/5) -> tie -> oldest s0 gets +1/+2/+2.
    expect(u(s, s0).power).toBe(6);
    expect(u(s, s0).maxHp).toBe(7);
    expect(u(s, s0).hp).toBe(7);
    expect(u(s, s1).power).toBe(5);

    // End of turn 3: Twin Sun first pulse on the lane-2 oldest Echoes; others do not repeat.
    s = passTurn(s).state;
    expect(s.turn).toBe(4);
    expect(u(s, g2).power).toBe(2);
    expect(u(s, s2).power).toBe(6);
    expect(u(s, g1).power).toBe(1);
    expect(u(s, g0).lane).toBe(1);
  });
});
