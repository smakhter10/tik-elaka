import { describe, expect, it } from "vitest";
import type { CardInstance, LaneIndex, MatchState } from "../../src/engine/types";
import { findUnit } from "../../src/engine/helpers";
import {
  NEUTRAL_LOCATIONS,
  addToken,
  addUnit,
  baseState,
  eventsOfType,
  findUnitByDef,
  passTurn,
  playCards,
  unitAt,
} from "../helpers";

function neutral(opts: Parameters<typeof baseState>[0] = {}): MatchState {
  return baseState({ locations: NEUTRAL_LOCATIONS, ...opts });
}

/** Re-read a unit from the latest state by its stable instance id. */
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

describe("character abilities — core mythology", () => {
  it("TE-001 Bonbibi heals every other ally here by 2 HP, not enemies", () => {
    let s = neutral();
    const ally = addUnit(s, "GUARDIAN", 0, "TE-005", { hp: 1 });
    const hurtEnemy = addUnit(s, "SHADOW", 0, "TE-005", { hp: 1 });
    s = playOne(s, "GUARDIAN", "TE-001", 0);
    expect(u(s, ally).hp).toBe(3);
    expect(u(s, hurtEnemy).hp).toBe(1);
  });

  it("TE-002 Chhayaraj copies the strongest enemy's current Power up to 12 and never lowers his own", () => {
    // Enemy stronger -> copies.
    let s = neutral();
    addUnit(s, "SHADOW", 0, "TE-044"); // 8 Power
    addUnit(s, "SHADOW", 0, "TE-040"); // 5 Power
    s = playOne(s, "GUARDIAN", "TE-002", 0);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-002")!.power).toBe(8);

    // Enemy far above 12 -> capped at 12.
    s = neutral();
    addUnit(s, "SHADOW", 0, "TE-044", { power: 20 });
    s = playOne(s, "GUARDIAN", "TE-002", 0);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-002")!.power).toBe(12);

    // Weaker enemies -> keeps printed 6.
    s = neutral();
    addUnit(s, "SHADOW", 0, "TE-048"); // 1 Power
    s = playOne(s, "GUARDIAN", "TE-002", 0);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-002")!.power).toBe(6);

    // Enemies elsewhere do not count.
    s = neutral();
    addUnit(s, "SHADOW", 1, "TE-044");
    s = playOne(s, "GUARDIAN", "TE-002", 0);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-002")!.power).toBe(6);
  });

  it("TE-005 Rokeya Noor draws 1 card", () => {
    const s = neutral();
    const deckBefore = s.players.GUARDIAN.deck.length;
    const after = playOne(s, "GUARDIAN", "TE-005", 0);
    expect(after.players.GUARDIAN.deck.length).toBe(deckBefore - 1);
    expect(after.players.GUARDIAN.hand).toHaveLength(1);
  });
});

describe("character abilities — historical legends", () => {
  it("TE-006 Nazrul Agni gains +3 only when his side's location score is lower (including himself)", () => {
    // 5 vs 10 -> lower -> 8
    let s = neutral();
    addUnit(s, "SHADOW", 0, "TE-044", { power: 10 });
    s = playOne(s, "GUARDIAN", "TE-006", 0);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-006")!.power).toBe(8);

    // 5 vs 5 -> tied -> stays 5
    s = neutral();
    addUnit(s, "SHADOW", 0, "TE-044", { power: 5 });
    s = playOne(s, "GUARDIAN", "TE-006", 0);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-006")!.power).toBe(5);

    // 5 vs 3 -> ahead -> stays 5
    s = neutral();
    addUnit(s, "SHADOW", 0, "TE-044", { power: 3 });
    s = playOne(s, "GUARDIAN", "TE-006", 0);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-006")!.power).toBe(5);
  });

  it("TE-004 Pritila deals 3 damage to the highest-current-HP enemy here", () => {
    let s = neutral();
    const big = addUnit(s, "SHADOW", 0, "TE-040"); // 5/5
    const small = addUnit(s, "SHADOW", 0, "TE-048"); // 1/2
    s = playOne(s, "GUARDIAN", "TE-004", 0);
    expect(u(s, big).hp).toBe(2);
    expect(u(s, small).hp).toBe(2);

    // Tie on HP -> oldest takes the damage (3 damage kills a 2-HP unit).
    s = neutral();
    const older = addUnit(s, "SHADOW", 0, "TE-048", { hp: 2 });
    const newer = addUnit(s, "SHADOW", 0, "TE-048", { hp: 2 });
    s = playOne(s, "GUARDIAN", "TE-004", 0);
    expect(alive(s, older)).toBe(false);
    expect(alive(s, newer)).toBe(true);
  });

  it("TE-009 Lalon Fakir heals the most injured other ally here by 3 HP (capped at max)", () => {
    let s = neutral();
    const badlyHurt = addUnit(s, "GUARDIAN", 0, "TE-040", { hp: 1 }); // missing 4
    const lightlyHurt = addUnit(s, "GUARDIAN", 0, "TE-048", { hp: 1 }); // missing 1
    s = playOne(s, "GUARDIAN", "TE-009", 0);
    expect(u(s, badlyHurt).hp).toBe(4);
    expect(u(s, lightlyHurt).hp).toBe(1);

    // No wounded ally -> nothing happens.
    s = neutral();
    const healthy = addUnit(s, "GUARDIAN", 0, "TE-040");
    s = playOne(s, "GUARDIAN", "TE-009", 0);
    expect(u(s, healthy).hp).toBe(5);
  });
});

describe("character abilities — football", () => {
  it("TE-037 Hamza Dhrubo gives each other ally here +2 Power and +1 max/current HP", () => {
    const s = neutral();
    const ally = addUnit(s, "GUARDIAN", 0, "TE-005"); // 2/4
    const hurtAlly = addUnit(s, "GUARDIAN", 0, "TE-048", { hp: 1 }); // 1/2, missing 1
    const enemy = addUnit(s, "SHADOW", 0, "TE-040");
    const after = playOne(s, "GUARDIAN", "TE-037", 0);
    expect(u(after, ally).power).toBe(4);
    expect(u(after, ally).hp).toBe(5);
    expect(u(after, ally).maxHp).toBe(5);
    expect(u(after, hurtAlly).power).toBe(3);
    expect(u(after, hurtAlly).maxHp).toBe(3);
    expect(u(after, hurtAlly).hp).toBe(2); // +1 current HP as well
    expect(u(after, enemy).power).toBe(5);
    expect(findUnitByDef(after, "GUARDIAN", 0, "TE-037")!.power).toBe(7);
  });

  it("TE-038 Jamal Joddha moves the oldest other ally to the lower-scoring adjacent lane, left wins ties", () => {
    // Lane 1: ally oldest; lane 0 score 2, lane 2 score 0 -> moves to lane 2.
    let s = neutral();
    const oldest = addUnit(s, "GUARDIAN", 1, "TE-048");
    addUnit(s, "GUARDIAN", 0, "TE-005"); // lane 0 score 2
    s = playOne(s, "GUARDIAN", "TE-038", 1);
    expect(u(s, oldest).lane).toBe(2);
    expect(unitAt(s, "GUARDIAN", 1).map((x) => x.instanceId)).not.toContain(oldest.instanceId);

    // Tie -> left wins: lane 0 score 2, lane 2 score 2 -> moves to lane 0.
    s = neutral();
    const tied = addUnit(s, "GUARDIAN", 1, "TE-048");
    addUnit(s, "GUARDIAN", 0, "TE-005"); // 2
    addUnit(s, "GUARDIAN", 2, "TE-005"); // 2
    s = playOne(s, "GUARDIAN", "TE-038", 1);
    expect(u(s, tied).lane).toBe(0);

    // Selected destination (lane 2) is full -> no move and no fallback to lane 0.
    s = neutral();
    const blocked = addUnit(s, "GUARDIAN", 1, "TE-048");
    addUnit(s, "GUARDIAN", 0, "TE-044"); // lane 0 score 8
    for (let i = 0; i < 4; i++) addUnit(s, "GUARDIAN", 2, "TE-048"); // lane 2 score 4 (full)
    s = playOne(s, "GUARDIAN", "TE-038", 1);
    expect(u(s, blocked).lane).toBe(1);

    // Leftmost lane can only move right.
    s = neutral();
    const left = addUnit(s, "GUARDIAN", 0, "TE-048");
    s = playOne(s, "GUARDIAN", "TE-038", 0);
    expect(u(s, left).lane).toBe(1);

    // Moved unit does not re-trigger its entry ability (Polash would summon a token).
    s = neutral();
    addUnit(s, "GUARDIAN", 1, "TE-048");
    s = playOne(s, "GUARDIAN", "TE-038", 1);
    expect(unitAt(s, "GUARDIAN", 2).filter((x) => x.definitionId === null)).toHaveLength(0);
  });

  it("TE-021 Sabina Shikha moves the oldest other ally one lane right if a slot is free", () => {
    let s = neutral();
    const oldest = addUnit(s, "GUARDIAN", 0, "TE-048");
    const newer = addUnit(s, "GUARDIAN", 0, "TE-005");
    s = playOne(s, "GUARDIAN", "TE-021", 0);
    expect(u(s, oldest).lane).toBe(1);
    expect(u(s, newer).lane).toBe(0);

    // Destination full -> stays.
    s = neutral();
    const blocked = addUnit(s, "GUARDIAN", 0, "TE-048");
    for (let i = 0; i < 4; i++) addUnit(s, "GUARDIAN", 1, "TE-048");
    s = playOne(s, "GUARDIAN", "TE-021", 0);
    expect(u(s, blocked).lane).toBe(0);

    // Rightmost lane -> cannot move.
    s = neutral();
    const rightmost = addUnit(s, "GUARDIAN", 2, "TE-048");
    s = playOne(s, "GUARDIAN", "TE-021", 2);
    expect(u(s, rightmost).lane).toBe(2);
  });

  it("TE-039 Rakib Bijoy gains +2 Power only when outnumbered by enemies", () => {
    let s = neutral();
    addUnit(s, "SHADOW", 0, "TE-048"); // 0 other allies vs 1 enemy
    s = playOne(s, "GUARDIAN", "TE-039", 0);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-039")!.power).toBe(5);

    s = neutral();
    addUnit(s, "GUARDIAN", 0, "TE-048"); // 1 other ally vs 1 enemy -> not fewer
    addUnit(s, "SHADOW", 0, "TE-048");
    s = playOne(s, "GUARDIAN", "TE-039", 0);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-039")!.power).toBe(3);

    s = neutral(); // 0 vs 0 -> not fewer
    s = playOne(s, "GUARDIAN", "TE-039", 0);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-039")!.power).toBe(3);
  });
});

describe("character abilities — cricket", () => {
  it("TE-018 Shakiraan deals 2 to the highest-Power enemy here and heals the most injured other ally by 2", () => {
    const s = neutral();
    const strongEnemy = addUnit(s, "SHADOW", 0, "TE-044"); // 8 Power
    const weakEnemy = addUnit(s, "SHADOW", 0, "TE-040"); // 5 Power
    const woundedAlly = addUnit(s, "GUARDIAN", 0, "TE-040", { hp: 1 });
    const after = playOne(s, "GUARDIAN", "TE-018", 0);
    expect(u(after, strongEnemy).hp).toBe(5);
    expect(u(after, weakEnemy).hp).toBe(5);
    expect(u(after, woundedAlly).hp).toBe(3);
    expect(findUnitByDef(after, "GUARDIAN", 0, "TE-018")!.power).toBe(5);
  });

  it("TE-020 Tamiraan gains +2 Power only when no other ally is here", () => {
    let s = neutral();
    s = playOne(s, "GUARDIAN", "TE-020", 0);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-020")!.power).toBe(7);

    s = neutral();
    addUnit(s, "GUARDIAN", 0, "TE-048");
    s = playOne(s, "GUARDIAN", "TE-020", 0);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-020")!.power).toBe(5);
  });

  it("TE-040 Taskin Tufaan deals 4 damage to the lowest-current-HP enemy here", () => {
    let s = neutral();
    const big = addUnit(s, "SHADOW", 0, "TE-040"); // 5 HP
    const small = addUnit(s, "SHADOW", 0, "TE-048"); // 2 HP
    s = playOne(s, "GUARDIAN", "TE-040", 0);
    expect(u(s, big).hp).toBe(5);
    expect(alive(s, small)).toBe(false);
    expect(s.removed.map((x) => x.instanceId)).toContain(small.instanceId);

    // Tie on current HP -> oldest is hit.
    s = neutral();
    const older = addUnit(s, "SHADOW", 0, "TE-048", { hp: 3, maxHp: 3 });
    const newer = addUnit(s, "SHADOW", 0, "TE-048", { hp: 3, maxHp: 3 });
    s = playOne(s, "GUARDIAN", "TE-040", 0);
    expect(alive(s, older)).toBe(false);
    expect(alive(s, newer)).toBe(true);
  });

  it("TE-041 Fizaan reduces the highest-Power enemy by 2 Power and deals 1 damage to it", () => {
    let s = neutral();
    const strongest = addUnit(s, "SHADOW", 0, "TE-044"); // 8/7
    s = playOne(s, "GUARDIAN", "TE-041", 0);
    expect(u(s, strongest).power).toBe(6);
    expect(u(s, strongest).hp).toBe(6);

    // Power floors at 0.
    s = neutral();
    const weak = addUnit(s, "SHADOW", 0, "TE-048"); // 1/2
    s = playOne(s, "GUARDIAN", "TE-041", 0);
    expect(u(s, weak).power).toBe(0);
    expect(u(s, weak).hp).toBe(1);

    // Shared target: surviving Nishor takes the Power reduction and the damage, then reacts once.
    s = neutral();
    const nishor = addUnit(s, "SHADOW", 0, "TE-042"); // 5/6
    s = playOne(s, "GUARDIAN", "TE-041", 0);
    expect(u(s, nishor).hp).toBe(5);
    expect(u(s, nishor).power).toBe(6); // 5 - 2 + 3
    expect(u(s, nishor).flags["reactionUsed"]).toBe(true);
  });
});

describe("character abilities — film, television & streaming", () => {
  it("TE-022 Chanchal Rupa copies the printed Power of the strongest other ally here only when higher", () => {
    let s = neutral();
    addUnit(s, "GUARDIAN", 0, "TE-044"); // printed 8, current 8
    s = playOne(s, "GUARDIAN", "TE-022", 0);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-022")!.power).toBe(8);

    // Strongest other ally is chosen by current Power, then its printed Power is copied.
    s = neutral();
    const weakenedStar = addUnit(s, "GUARDIAN", 0, "TE-044", { power: 2 });
    addUnit(s, "GUARDIAN", 0, "TE-005"); // current 2, printed 2; weakenedStar is older -> selected
    s = playOne(s, "GUARDIAN", "TE-022", 0);
    expect(u(s, weakenedStar).power).toBe(2);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-022")!.power).toBe(8);

    // Printed Power not higher -> stays 3.
    s = neutral();
    addUnit(s, "GUARDIAN", 0, "TE-048"); // printed 1
    s = playOne(s, "GUARDIAN", "TE-022", 0);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-022")!.power).toBe(3);

    // No other ally -> stays 3.
    s = neutral();
    s = playOne(s, "GUARDIAN", "TE-022", 0);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-022")!.power).toBe(3);
  });

  it("TE-024 Moshar Rosh reduces the highest-Power enemy here by 2 (minimum 0)", () => {
    let s = neutral();
    const top = addUnit(s, "SHADOW", 0, "TE-044"); // 8
    const low = addUnit(s, "SHADOW", 0, "TE-040"); // 5
    s = playOne(s, "GUARDIAN", "TE-024", 0);
    expect(u(s, top).power).toBe(6);
    expect(u(s, low).power).toBe(5);

    s = neutral();
    const tiny = addUnit(s, "SHADOW", 0, "TE-048"); // 1
    s = playOne(s, "GUARDIAN", "TE-024", 0);
    expect(u(s, tiny).power).toBe(0);
  });

  it("TE-042 Nishor gains +3 Power the first time he takes damage and survives, once per match", () => {
    let s = neutral();
    const nishor = addUnit(s, "SHADOW", 0, "TE-042"); // 5/6
    s = playCards(s, "GUARDIAN", [{ cardId: "TE-018", lane: 0 }]).state; // 2 damage
    expect(u(s, nishor).hp).toBe(4);
    expect(u(s, nishor).power).toBe(8);
    expect(u(s, nishor).flags["reactionUsed"]).toBe(true);

    // Second surviving damage: no further Power gain.
    s = playCards(s, "GUARDIAN", [{ cardId: "TE-018", lane: 0 }]).state;
    expect(u(s, nishor).hp).toBe(2);
    expect(u(s, nishor).power).toBe(8);

    // Lethal damage removes him.
    s = playCards(s, "GUARDIAN", [{ cardId: "TE-018", lane: 0 }]).state;
    expect(alive(s, nishor)).toBe(false);
  });

  it("TE-042 Nishor does not react when damage is prevented", () => {
    const s = baseState({ locations: ["TE-L09", "TE-L02", "TE-L07"] });
    const nishor = addUnit(s, "SHADOW", 0, "TE-042");
    const after = playCards(s, "GUARDIAN", [{ cardId: "TE-018", lane: 0 }]);
    expect(u(after.state, nishor).hp).toBe(6);
    expect(u(after.state, nishor).power).toBe(5);
    expect(u(after.state, nishor).flags["reactionUsed"]).toBeUndefined();
    expect(eventsOfType(after.events, "DAMAGE_PREVENTED")).toHaveLength(1);
  });

  it("TE-043 Apurvayan buffs and heals the oldest ally at each adjacent lane", () => {
    const s = neutral();
    const lane0Oldest = addUnit(s, "GUARDIAN", 0, "TE-040", { hp: 3 });
    const lane0Newer = addUnit(s, "GUARDIAN", 0, "TE-005");
    const lane2Ally = addUnit(s, "GUARDIAN", 2, "TE-048", { hp: 1 });
    const after = playOne(s, "GUARDIAN", "TE-043", 1);
    expect(u(after, lane0Oldest).power).toBe(6);
    expect(u(after, lane0Oldest).hp).toBe(4);
    expect(u(after, lane0Newer).power).toBe(2);
    expect(u(after, lane2Ally).power).toBe(2);
    expect(u(after, lane2Ally).hp).toBe(2);
    // Own lane ally untouched.
    expect(findUnitByDef(after, "GUARDIAN", 1, "TE-043")!.power).toBe(3);
  });

  it("TE-044 Shakib Sheraan gains +2 with an enemy here and gives the oldest other ally +2", () => {
    let s = neutral();
    const ally = addUnit(s, "GUARDIAN", 0, "TE-048");
    addUnit(s, "SHADOW", 0, "TE-048");
    s = playOne(s, "GUARDIAN", "TE-044", 0);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-044")!.power).toBe(10);
    expect(u(s, ally).power).toBe(3);

    // No enemy -> no self bonus; ally still buffed.
    s = neutral();
    const soloAlly = addUnit(s, "GUARDIAN", 0, "TE-048");
    s = playOne(s, "GUARDIAN", "TE-044", 0);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-044")!.power).toBe(8);
    expect(u(s, soloAlly).power).toBe(3);

    // No ally -> no crash, no buff.
    s = neutral();
    addUnit(s, "SHADOW", 0, "TE-048");
    s = playOne(s, "GUARDIAN", "TE-044", 0);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-044")!.power).toBe(10);
  });

  it("TE-045 Mehza Noor gives the lowest-current-HP other ally here +3 max and current HP", () => {
    const s = neutral();
    const healthy = addUnit(s, "GUARDIAN", 0, "TE-005"); // 2/4
    const fragile = addUnit(s, "GUARDIAN", 0, "TE-040", { hp: 1 }); // 5/5 -> 1 current
    const after = playOne(s, "GUARDIAN", "TE-045", 0);
    expect(u(after, fragile).hp).toBe(4);
    expect(u(after, fragile).maxHp).toBe(8);
    expect(u(after, healthy).hp).toBe(4);
    expect(u(after, healthy).maxHp).toBe(4);
  });

  it("TE-046 Farin Tara draws 1 only when an ally is at an adjacent lane", () => {
    let s = neutral();
    addUnit(s, "GUARDIAN", 0, "TE-048");
    const deckBefore = s.players.GUARDIAN.deck.length;
    const withAdj = playOne(s, "GUARDIAN", "TE-046", 1);
    expect(withAdj.players.GUARDIAN.deck.length).toBe(deckBefore - 1);

    // Ally only in the same lane -> no draw.
    s = neutral();
    addUnit(s, "GUARDIAN", 0, "TE-048");
    const sameLane = playOne(s, "GUARDIAN", "TE-046", 0);
    expect(sameLane.players.GUARDIAN.deck.length).toBe(deckBefore);

    // Enemy in adjacent lane does not count.
    s = neutral();
    addUnit(s, "SHADOW", 0, "TE-048");
    const enemyAdj = playOne(s, "GUARDIAN", "TE-046", 1);
    expect(enemyAdj.players.GUARDIAN.deck.length).toBe(deckBefore);
  });

  it("TE-047 Tisha Jhinuk gains +1 Power at end of turn with another ally here, up to +3 total", () => {
    let s = neutral();
    const tisha = addUnit(s, "GUARDIAN", 0, "TE-047"); // 3/4
    addUnit(s, "GUARDIAN", 0, "TE-048");
    s = passTurn(s).state; // end of turn 1
    expect(u(s, tisha).power).toBe(4);
    s = passTurn(s).state; // end of turn 2
    expect(u(s, tisha).power).toBe(5);
    s = passTurn(s).state; // end of turn 3
    expect(u(s, tisha).power).toBe(6);
    s = passTurn(s).state; // end of turn 4 -> capped
    expect(u(s, tisha).power).toBe(6);
    expect(u(s, tisha).flags["jewelChorusBonus"]).toBe(3);
  });

  it("TE-047 Tisha Jhinuk gains nothing when alone at end of turn", () => {
    let s = neutral();
    const tisha = addUnit(s, "GUARDIAN", 0, "TE-047");
    s = passTurn(s).state;
    s = passTurn(s).state;
    expect(u(s, tisha).power).toBe(3);
    expect(u(s, tisha).flags["jewelChorusBonus"]).toBeUndefined();
  });

  it("TE-048 Polash Rong summons a 1/1 blank Echo token here if a slot is free", () => {
    let s = neutral();
    s = playOne(s, "GUARDIAN", "TE-048", 0);
    const units = unitAt(s, "GUARDIAN", 0);
    expect(units).toHaveLength(2);
    const token = units.find((x) => x.definitionId === null)!;
    expect(token.power).toBe(1);
    expect(token.hp).toBe(1);
    expect(token.maxHp).toBe(1);
    expect(token.owner).toBe("GUARDIAN");
    expect(token.slot).toBe(1);

    // Lane full after Polash lands (3 pre-existing occupants) -> no token.
    s = neutral();
    addUnit(s, "GUARDIAN", 0, "TE-048");
    addUnit(s, "GUARDIAN", 0, "TE-048");
    addUnit(s, "GUARDIAN", 0, "TE-048");
    s = playOne(s, "GUARDIAN", "TE-048", 0);
    expect(unitAt(s, "GUARDIAN", 0)).toHaveLength(4);
    expect(unitAt(s, "GUARDIAN", 0).filter((x) => x.definitionId === null)).toHaveLength(0);

    // Pending reservation protects a slot from the token.
    s = neutral();
    addUnit(s, "GUARDIAN", 0, "TE-048");
    addUnit(s, "GUARDIAN", 0, "TE-048");
    const after = playCards(s, "GUARDIAN", [
      { cardId: "TE-048", lane: 0 },
      { cardId: "TE-048", lane: 0 },
    ]).state;
    expect(unitAt(after, "GUARDIAN", 0)).toHaveLength(4);
    expect(unitAt(after, "GUARDIAN", 0).filter((x) => x.definitionId === null)).toHaveLength(0);
  });
});

describe("character abilities — public life & politics", () => {
  it("TE-049 Yunus Shunno gives the lowest-Power ally at each other location +2 Power", () => {
    const s = neutral();
    const lane0Low = addUnit(s, "GUARDIAN", 0, "TE-048"); // 1
    const lane0High = addUnit(s, "GUARDIAN", 0, "TE-005"); // 2
    const lane1Ally = addUnit(s, "GUARDIAN", 1, "TE-048");
    const lane2Ally = addUnit(s, "GUARDIAN", 2, "TE-040"); // 5
    const after = playOne(s, "GUARDIAN", "TE-049", 1);
    expect(u(after, lane0Low).power).toBe(3);
    expect(u(after, lane0High).power).toBe(2);
    expect(u(after, lane2Ally).power).toBe(7);
    expect(u(after, lane1Ally).power).toBe(1); // own lane untouched
    expect(findUnitByDef(after, "GUARDIAN", 1, "TE-049")!.power).toBe(3);
  });

  it("TE-050 Nahid Shikha rallies other allies and gains +1 herself only if at least two gained Power", () => {
    // Two allies -> both +1, self 4.
    let s = neutral();
    const a = addUnit(s, "GUARDIAN", 0, "TE-048");
    const b = addUnit(s, "GUARDIAN", 0, "TE-005");
    s = playOne(s, "GUARDIAN", "TE-050", 0);
    expect(u(s, a).power).toBe(2);
    expect(u(s, b).power).toBe(3);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-050")!.power).toBe(4);

    // One ally -> ally +1, self stays 3.
    s = neutral();
    const solo = addUnit(s, "GUARDIAN", 0, "TE-048");
    s = playOne(s, "GUARDIAN", "TE-050", 0);
    expect(u(s, solo).power).toBe(2);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-050")!.power).toBe(3);

    // Zero allies -> self stays 3.
    s = neutral();
    s = playOne(s, "GUARDIAN", "TE-050", 0);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-050")!.power).toBe(3);
  });

  it("TE-051 Partho Bakya gives the lowest-Power other ally here +2 Power and heals it by 1", () => {
    const s = neutral();
    const weakest = addUnit(s, "GUARDIAN", 0, "TE-048", { hp: 1 }); // power 1
    const stronger = addUnit(s, "GUARDIAN", 0, "TE-040"); // power 5
    const after = playOne(s, "GUARDIAN", "TE-051", 0);
    expect(u(after, weakest).power).toBe(3);
    expect(u(after, weakest).hp).toBe(2);
    expect(u(after, stronger).power).toBe(5);
    expect(u(after, stronger).hp).toBe(5);

    // No other ally -> nothing.
    const solo = neutral();
    const only = playOne(solo, "GUARDIAN", "TE-051", 0);
    expect(findUnitByDef(only, "GUARDIAN", 0, "TE-051")!.power).toBe(3);
  });
});

describe("character abilities — music & dance", () => {
  it("TE-017 Tahsaan gives all other allies here +1 Power", () => {
    const s = neutral();
    const a = addUnit(s, "GUARDIAN", 0, "TE-048");
    const b = addUnit(s, "GUARDIAN", 0, "TE-040");
    const enemy = addUnit(s, "SHADOW", 0, "TE-048");
    const after = playOne(s, "GUARDIAN", "TE-017", 0);
    expect(u(after, a).power).toBe(2);
    expect(u(after, b).power).toBe(6);
    expect(u(after, enemy).power).toBe(1);
    expect(findUnitByDef(after, "GUARDIAN", 0, "TE-017")!.power).toBe(3);
  });

  it("TE-052 Pritom Shoor gains +1 Power per other ally here, maximum +3", () => {
    let s = neutral();
    s = playOne(s, "GUARDIAN", "TE-052", 0);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-052")!.power).toBe(4);

    s = neutral();
    addUnit(s, "GUARDIAN", 0, "TE-048");
    addUnit(s, "GUARDIAN", 0, "TE-048");
    s = playOne(s, "GUARDIAN", "TE-052", 0);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-052")!.power).toBe(6);

    s = neutral();
    addUnit(s, "GUARDIAN", 0, "TE-048");
    addUnit(s, "GUARDIAN", 0, "TE-048");
    addUnit(s, "GUARDIAN", 0, "TE-048");
    s = playOne(s, "GUARDIAN", "TE-052", 0);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-052")!.power).toBe(7);
  });

  it("TE-053 Xefera reduces each enemy here by 1 Power (minimum 0)", () => {
    const s = neutral();
    const a = addUnit(s, "SHADOW", 0, "TE-048"); // 1 -> 0
    const b = addUnit(s, "SHADOW", 0, "TE-040"); // 5 -> 4
    const elsewhere = addUnit(s, "SHADOW", 1, "TE-040");
    const after = playOne(s, "GUARDIAN", "TE-053", 0);
    expect(u(after, a).power).toBe(0);
    expect(u(after, b).power).toBe(4);
    expect(u(after, elsewhere).power).toBe(5);
  });

  it("TE-054 Ridy Nritya moves to the lower-scoring adjacent lane and gains +2 Power only if moved", () => {
    // Both adjacent scores equal (0) -> left wins ties -> lane 0, gains +2.
    let s = neutral();
    s = playOne(s, "GUARDIAN", "TE-054", 1);
    let ridy = findUnitByDef(s, "GUARDIAN", 0, "TE-054");
    expect(ridy).toBeDefined();
    expect(ridy!.power).toBe(4);

    // Right lane lower -> moves right, gains +2.
    s = neutral();
    addUnit(s, "GUARDIAN", 0, "TE-005"); // lane 0 score 2 > lane 2 score 0
    s = playOne(s, "GUARDIAN", "TE-054", 1);
    ridy = findUnitByDef(s, "GUARDIAN", 2, "TE-054");
    expect(ridy).toBeDefined();
    expect(ridy!.power).toBe(4);

    // Selected destination (lane 0) is full -> fails without fallback and without +2.
    s = neutral();
    for (let i = 0; i < 4; i++) addUnit(s, "GUARDIAN", 0, "TE-048"); // lane 0 score 4 (full)
    addUnit(s, "GUARDIAN", 2, "TE-044"); // lane 2 score 8
    s = playOne(s, "GUARDIAN", "TE-054", 1);
    ridy = findUnitByDef(s, "GUARDIAN", 1, "TE-054");
    expect(ridy).toBeDefined();
    expect(ridy!.power).toBe(2);

    // From lane 0 the only adjacent lane is lane 1.
    s = neutral();
    s = playOne(s, "GUARDIAN", "TE-054", 0);
    expect(findUnitByDef(s, "GUARDIAN", 1, "TE-054")?.power).toBe(4);
  });
});

describe("character abilities — digital creators & influencers", () => {
  it("TE-031 Rafsaan Bhoj heals the most injured other ally by 2 and gives it +1 Power; no wounded ally means nothing", () => {
    let s = neutral();
    const hurt = addUnit(s, "GUARDIAN", 0, "TE-040", { hp: 2 }); // missing 3
    const healthy = addUnit(s, "GUARDIAN", 0, "TE-048");
    s = playOne(s, "GUARDIAN", "TE-031", 0);
    expect(u(s, hurt).hp).toBe(4);
    expect(u(s, hurt).power).toBe(6);
    expect(u(s, healthy).power).toBe(1);
    expect(u(s, healthy).hp).toBe(2);

    // No wounded ally -> neither heal nor Power buff.
    s = neutral();
    const full = addUnit(s, "GUARDIAN", 0, "TE-040");
    s = playOne(s, "GUARDIAN", "TE-031", 0);
    expect(u(s, full).hp).toBe(5);
    expect(u(s, full).power).toBe(5);
  });

  it("TE-029 Nadir Pathik moves himself to the lower-scoring adjacent lane with space, left wins ties", () => {
    // Lane 0, lane 1 empty -> moves right.
    let s = neutral();
    s = playOne(s, "GUARDIAN", "TE-029", 0);
    expect(findUnitByDef(s, "GUARDIAN", 1, "TE-029")?.power).toBe(3);

    // Lane 1, both adjacent lanes equal (0) -> left wins ties -> lane 0.
    s = neutral();
    s = playOne(s, "GUARDIAN", "TE-029", 1);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-029")).toBeDefined();

    // Lane 1, lane 2 lower -> lane 2.
    s = neutral();
    addUnit(s, "GUARDIAN", 0, "TE-005"); // lane 0 score 2
    s = playOne(s, "GUARDIAN", "TE-029", 1);
    expect(findUnitByDef(s, "GUARDIAN", 2, "TE-029")).toBeDefined();

    // Selected destination full -> stays in origin lane.
    s = neutral();
    for (let i = 0; i < 4; i++) addUnit(s, "GUARDIAN", 1, "TE-048");
    s = playOne(s, "GUARDIAN", "TE-029", 0);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-029")?.power).toBe(3);
  });

  it("TE-027 Ayman Shikkha draws 1 card", () => {
    const s = neutral();
    const deckBefore = s.players.GUARDIAN.deck.length;
    const after = playOne(s, "GUARDIAN", "TE-027", 0);
    expect(after.players.GUARDIAN.deck.length).toBe(deckBefore - 1);
    expect(after.players.GUARDIAN.hand).toHaveLength(1);
  });

  it("TE-028 Muneira gives the oldest other ally here +2 Power", () => {
    const s = neutral();
    const oldest = addUnit(s, "GUARDIAN", 0, "TE-048");
    const newer = addUnit(s, "GUARDIAN", 0, "TE-040");
    const after = playOne(s, "GUARDIAN", "TE-028", 0);
    expect(u(after, oldest).power).toBe(3);
    expect(u(after, newer).power).toBe(5);
  });

  it("TE-032 Prottoy Natok reduces the newest enemy here by 3 Power (minimum 0)", () => {
    let s = neutral();
    const older = addUnit(s, "SHADOW", 0, "TE-040"); // 5
    const newest = addUnit(s, "SHADOW", 0, "TE-044"); // 8 -> 5
    s = playOne(s, "GUARDIAN", "TE-032", 0);
    expect(u(s, older).power).toBe(5);
    expect(u(s, newest).power).toBe(5);

    s = neutral();
    const only = addUnit(s, "SHADOW", 0, "TE-048"); // 1 -> 0
    s = playOne(s, "GUARDIAN", "TE-032", 0);
    expect(u(s, only).power).toBe(0);
  });

  it("TE-033 Raba Jhakanaka gives the weakest other ally here +2 Power only if an enemy is present", () => {
    // Enemy present -> weakest other ally gets +2.
    let s = neutral();
    const weakAlly = addUnit(s, "GUARDIAN", 0, "TE-005"); // 2
    const strongAlly = addUnit(s, "GUARDIAN", 0, "TE-040"); // 5
    addUnit(s, "SHADOW", 0, "TE-048");
    s = playOne(s, "GUARDIAN", "TE-033", 0);
    expect(u(s, weakAlly).power).toBe(4);
    expect(u(s, strongAlly).power).toBe(5);

    // No enemy -> no buff.
    s = neutral();
    const noEnemyAlly = addUnit(s, "GUARDIAN", 0, "TE-005");
    s = playOne(s, "GUARDIAN", "TE-033", 0);
    expect(u(s, noEnemyAlly).power).toBe(2);

    // Enemy present but no other ally -> nothing happens.
    s = neutral();
    addUnit(s, "SHADOW", 0, "TE-048");
    s = playOne(s, "GUARDIAN", "TE-033", 0);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-033")!.power).toBe(3);
  });

  it("tokens are blank 1/1 Echoes with no entry effect and count as allies for abilities", () => {
    let s = neutral();
    const polash = addUnit(s, "GUARDIAN", 0, "TE-048"); // oldest other ally
    const token = addToken(s, "GUARDIAN", 0);
    s = playOne(s, "GUARDIAN", "TE-028", 0);
    expect(u(s, polash).power).toBe(3); // oldest other ally was Polash
    expect(u(s, token).power).toBe(1); // token untouched
    expect(u(s, token).definitionId).toBeNull();
  });
});
