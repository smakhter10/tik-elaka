import { describe, expect, it } from "vitest";
import type { CardInstance, LaneIndex, MatchState } from "../../src/engine/types";
import { findUnit } from "../../src/engine/helpers";
import { resolveNext } from "../../src/engine/gameEngine";
import {
  NEUTRAL_LOCATIONS,
  addToken,
  addUnit,
  baseState,
  commitBoth,
  eventsOfType,
  findUnitByDef,
  forceEndTurn,
  passTurn,
  playCards as playToEntries,
  resolveCombatStep,
  unitAt,
} from "../helpers";
import type { GameEvent } from "../../src/engine/types";

/** Play through the real command path but stop before automatic combat. */
function playCards(
  state: MatchState,
  side: "GUARDIAN" | "SHADOW",
  plays: Array<{ cardId: string; lane: 0 | 1 | 2 }>,
  opts: { energy?: number } = {},
) {
  return playToEntries(state, side, plays, opts);
}

function basicDamageEvents(events: GameEvent[]): GameEvent[] {
  return eventsOfType(events, "DAMAGE_DEALT").filter(
    (e) => e.data?.reason === "basic-combat",
  );
}

function attackPools(events: GameEvent[]): GameEvent[] {
  return eventsOfType(events, "ATTACK_POOL").filter(
    (e) => e.data?.attackerSide === "GUARDIAN",
  );
}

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
  it("TE-001 Bonbibi heals every other ally here by 2 HP (capped at max), not enemies", () => {
    let s = neutral();
    const ally = addUnit(s, "GUARDIAN", 0, "TE-005", { hp: 1 });
    const healthy = addUnit(s, "GUARDIAN", 0, "TE-040"); // 5/5 full
    const hurtEnemy = addUnit(s, "SHADOW", 0, "TE-005", { hp: 1 });
    s = playOne(s, "GUARDIAN", "TE-001", 0);
    expect(u(s, ally).hp).toBe(3);
    expect(u(s, healthy).hp).toBe(5); // heal caps at max HP
    expect(u(s, hurtEnemy).hp).toBe(1);
  });

  it("TE-002 Chhayaraj copies the strongest enemy's current Attack capped at 8 and never lowers his own", () => {
    // Enemy stronger -> copies.
    let s = neutral();
    addUnit(s, "SHADOW", 0, "TE-044"); // 6 Attack
    addUnit(s, "SHADOW", 0, "TE-040"); // 4 Attack
    s = playOne(s, "GUARDIAN", "TE-002", 0);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-002")!.attack).toBe(6);

    // Enemy far above 8 -> capped at 8 (§5: cap limits only the copied value).
    s = neutral();
    addUnit(s, "SHADOW", 0, "TE-044", { attack: 20 });
    s = playOne(s, "GUARDIAN", "TE-002", 0);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-002")!.attack).toBe(8);

    // Weaker enemies -> keeps printed 5.
    s = neutral();
    addUnit(s, "SHADOW", 0, "TE-048"); // 1 Attack
    s = playOne(s, "GUARDIAN", "TE-002", 0);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-002")!.attack).toBe(5);

    // Enemies elsewhere do not count.
    s = neutral();
    addUnit(s, "SHADOW", 1, "TE-044");
    s = playOne(s, "GUARDIAN", "TE-002", 0);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-002")!.attack).toBe(5);
  });

  it("TE-005 Rokeya Noor draws 1 card; empty deck draws nothing", () => {
    const s = neutral();
    const deckBefore = s.players.GUARDIAN.deck.length;
    const after = playOne(s, "GUARDIAN", "TE-005", 0);
    expect(after.players.GUARDIAN.deck.length).toBe(deckBefore - 1);
    expect(after.players.GUARDIAN.hand).toHaveLength(1);

    // Empty deck: no crash, no card.
    const empty = neutral();
    empty.players.GUARDIAN.deck = [];
    const dry = playOne(empty, "GUARDIAN", "TE-005", 0);
    expect(dry.players.GUARDIAN.hand).toHaveLength(0);
  });
});

describe("character abilities — historical legends", () => {
  it("TE-006 Nazrul Agni gains +3 Attack from the combat snapshot when his side's lane HP is lower", () => {
    // Entry-stage Attack stays 4; the bonus applies when combat begins.
    // 4 HP vs 10 HP -> lower -> 4 + 3 = 7 pooled.
    const s = neutral();
    addUnit(s, "SHADOW", 0, "TE-044", { hp: 10, maxHp: 10 });
    const before = playOne(s, "GUARDIAN", "TE-006", 0);
    expect(findUnitByDef(before, "GUARDIAN", 0, "TE-006")!.attack).toBe(4); // entry stage

    let out = commitBoth(
      neutral(),
      [{ cardId: "TE-006", lane: 0 }],
      [{ cardId: "TE-044", lane: 0 }],
      { stopAfter: "entries" },
    );
    out = resolveCombatStep(out.state);
    // Nazrul 4 HP vs Shakib 7 HP: lower -> 4 + 3 = 7 pooled.
    const pools = attackPools(out.events);
    expect(pools).toHaveLength(1);
    expect(pools[0]!.data?.amount).toBe(7);

    // 5 vs 5 -> tied -> stays 4 (no bonus; pool is plain 4).
    let t = neutral();
    addUnit(t, "SHADOW", 0, "TE-044", { hp: 5 });
    t = playOne(t, "GUARDIAN", "TE-006", 0);
    const tie = resolveCombatStep(t);
    expect(attackPools(tie.events)[0]!.data?.amount).toBe(4);

    // 5 vs 3 -> ahead -> stays 4 (no bonus; pool is plain 4).
    let a = neutral();
    addUnit(a, "SHADOW", 0, "TE-044", { hp: 3 });
    a = playOne(a, "GUARDIAN", "TE-006", 0);
    const ahead = resolveCombatStep(a);
    expect(attackPools(ahead.events)[0]!.data?.amount).toBe(4);
  });

  it("TE-004 Pritila deals 2 damage to the highest-current-HP enemy here, no overflow", () => {
    let s = neutral();
    const big = addUnit(s, "SHADOW", 0, "TE-040"); // 4 ATK / 5 HP
    const small = addUnit(s, "SHADOW", 0, "TE-048"); // 1/1
    s = playOne(s, "GUARDIAN", "TE-004", 0);
    expect(u(s, big).hp).toBe(3);
    expect(u(s, small).hp).toBe(1);

    // Tie on HP -> oldest takes the damage (2 damage kills a 2-HP unit).
    s = neutral();
    const older = addUnit(s, "SHADOW", 0, "TE-048", { hp: 2, maxHp: 2 });
    const newer = addUnit(s, "SHADOW", 0, "TE-048", { hp: 2, maxHp: 2 });
    s = playOne(s, "GUARDIAN", "TE-004", 0);
    expect(alive(s, older)).toBe(false);
    expect(alive(s, newer)).toBe(true);

    // No enemies here -> nothing happens (and no crash).
    s = neutral();
    const lone = playOne(s, "GUARDIAN", "TE-004", 0);
    expect(findUnitByDef(lone, "GUARDIAN", 0, "TE-004")!.hp).toBe(3);
  });

  it("TE-009 Lalon Fakir heals the most injured other ally here by 3 HP (capped at max)", () => {
    let s = neutral();
    const badlyHurt = addUnit(s, "GUARDIAN", 0, "TE-040", { hp: 1 }); // missing 4
    const lightlyHurt = addUnit(s, "GUARDIAN", 0, "TE-005", { hp: 2 }); // 2/4, missing 2
    s = playOne(s, "GUARDIAN", "TE-009", 0);
    expect(u(s, badlyHurt).hp).toBe(4);
    expect(u(s, lightlyHurt).hp).toBe(2);

    // No wounded ally -> nothing happens.
    s = neutral();
    const healthy = addUnit(s, "GUARDIAN", 0, "TE-040");
    s = playOne(s, "GUARDIAN", "TE-009", 0);
    expect(u(s, healthy).hp).toBe(5);
  });
});

describe("character abilities — football", () => {
  it("TE-037 Hamza Dhrubo gives each other ally here +2 maximum and current HP", () => {
    const s = neutral();
    const ally = addUnit(s, "GUARDIAN", 0, "TE-005"); // 1/4
    const hurtAlly = addUnit(s, "GUARDIAN", 0, "TE-048", { hp: 1 }); // 1/1
    const enemy = addUnit(s, "SHADOW", 0, "TE-040");
    const after = playOne(s, "GUARDIAN", "TE-037", 0);
    expect(u(after, ally).hp).toBe(6);
    expect(u(after, ally).maxHp).toBe(6);
    expect(u(after, ally).attack).toBe(1); // no Attack change
    expect(u(after, hurtAlly).maxHp).toBe(3);
    expect(u(after, hurtAlly).hp).toBe(3); // +2 current as well
    expect(u(after, enemy).maxHp).toBe(5); // enemies untouched
    expect(findUnitByDef(after, "GUARDIAN", 0, "TE-037")!.maxHp).toBe(8); // self untouched
  });

  it("TE-038 Jamal Joddha moves the oldest other ally to the lower-scoring adjacent lane, left wins ties", () => {
    // Lane 1: ally oldest; lane 0 HP 4, lane 2 HP 0 -> moves to lane 2.
    let s = neutral();
    const oldest = addUnit(s, "GUARDIAN", 1, "TE-048");
    addUnit(s, "GUARDIAN", 0, "TE-005"); // lane 0 HP 4
    s = playOne(s, "GUARDIAN", "TE-038", 1);
    expect(u(s, oldest).lane).toBe(2);
    expect(unitAt(s, "GUARDIAN", 1).map((x) => x.instanceId)).not.toContain(oldest.instanceId);

    // Tie -> left wins: lane 0 HP 4, lane 2 HP 4 -> moves to lane 0.
    s = neutral();
    const tied = addUnit(s, "GUARDIAN", 1, "TE-048");
    addUnit(s, "GUARDIAN", 0, "TE-005"); // 4
    addUnit(s, "GUARDIAN", 2, "TE-005"); // 4
    s = playOne(s, "GUARDIAN", "TE-038", 1);
    expect(u(s, tied).lane).toBe(0);

    // Selected destination (lane 2) is full -> no move and no fallback to lane 0.
    s = neutral();
    const blocked = addUnit(s, "GUARDIAN", 1, "TE-048");
    addUnit(s, "GUARDIAN", 0, "TE-044"); // lane 0 HP 7
    for (let i = 0; i < 4; i++) addUnit(s, "GUARDIAN", 2, "TE-048"); // lane 2 HP 4 (full)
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

  it("TE-039 Rakib Bijoy gains +2 Attack at combat when enemies outnumber his whole formation", () => {
    // 1 ally + Rakib (2) vs 3 enemies: enemies outnumber formation -> pooled 4.
    let s = neutral();
    addUnit(s, "GUARDIAN", 0, "TE-048");
    addUnit(s, "SHADOW", 0, "TE-048");
    addUnit(s, "SHADOW", 0, "TE-048");
    addUnit(s, "SHADOW", 0, "TE-048");
    let out = playCards(s, "GUARDIAN", [{ cardId: "TE-039", lane: 0 }]);
    out = resolveCombatStep(out.state);
    const pools = attackPools(out.events);
    expect(pools).toHaveLength(1);
    expect(pools[0]!.data?.amount).toBe(4);

    // 2 allies + Rakib (3) vs 2 enemies: not outnumbered -> pooled 2.
    s = neutral();
    addUnit(s, "GUARDIAN", 0, "TE-048");
    addUnit(s, "GUARDIAN", 0, "TE-048");
    addUnit(s, "SHADOW", 0, "TE-048");
    addUnit(s, "SHADOW", 0, "TE-048");
    let tie = playCards(s, "GUARDIAN", [{ cardId: "TE-039", lane: 0 }]);
    tie = resolveCombatStep(tie.state);
    expect(attackPools(tie.events)[0]!.data?.amount).toBe(2);

    // Rakib alone vs nothing -> pooled 2, discarded (empty opposing lane).
    s = neutral();
    let solo = playCards(s, "GUARDIAN", [{ cardId: "TE-039", lane: 0 }]);
    solo = resolveCombatStep(solo.state);
    const pools3 = attackPools(solo.events);
    expect(pools3).toHaveLength(1);
    expect(pools3[0]!.data?.amount).toBe(2);
    expect(pools3[0]!.data?.discarded).toBe(2);
  });
});

describe("character abilities — cricket", () => {
  it("TE-018 Shakiraan deals 2 to the highest-HP enemy here and heals the most injured other ally by 2, independently", () => {
    let s = neutral();
    const bigEnemy = addUnit(s, "SHADOW", 0, "TE-044"); // 7 HP highest
    const smallEnemy = addUnit(s, "SHADOW", 0, "TE-040"); // 5 HP
    const woundedAlly = addUnit(s, "GUARDIAN", 0, "TE-040", { hp: 1 }); // missing 4
    const after = playOne(s, "GUARDIAN", "TE-018", 0);
    expect(u(after, bigEnemy).hp).toBe(5); // 7 - 2 damage sub-effect
    expect(u(after, smallEnemy).hp).toBe(5); // untouched
    expect(u(after, woundedAlly).hp).toBe(3); // heal sub-effect (capped at 5)
    expect(findUnitByDef(after, "GUARDIAN", 0, "TE-018")!.attack).toBe(3);

    // Damage sub-effect succeeds even when the heal sub-effect has no target.
    s = neutral();
    const onlyEnemy = addUnit(s, "SHADOW", 0, "TE-044");
    const solo = playOne(s, "GUARDIAN", "TE-018", 0);
    expect(u(solo, onlyEnemy).hp).toBe(5);

    // Heal sub-effect succeeds even when there are no enemies (Shakiraan 3/5 full).
    s = neutral();
    const hurtAlly = addUnit(s, "GUARDIAN", 0, "TE-040", { hp: 1 });
    const noEnemy = playOne(s, "GUARDIAN", "TE-018", 0);
    expect(u(noEnemy, hurtAlly).hp).toBe(3);
  });

  it("TE-020 Tamiraan gains +2 Attack at combat when no other ally is here", () => {
    // Solo: pooled 3 + 2 = 5.
    let s = neutral();
    let out = playCards(s, "GUARDIAN", [{ cardId: "TE-020", lane: 0 }]);
    out = resolveCombatStep(out.state);
    expect(attackPools(out.events)[0]!.data?.amount).toBe(5);

    // Another ally here -> pooled 3.
    s = neutral();
    addUnit(s, "GUARDIAN", 0, "TE-048");
    out = playCards(s, "GUARDIAN", [{ cardId: "TE-020", lane: 0 }]);
    out = resolveCombatStep(out.state);
    expect(attackPools(out.events)[0]!.data?.amount).toBe(3);
  });

  it("TE-040 Taskin gains +2 Attack at combat when at least two enemies are here", () => {
    // Both enemies survive entry (no entry damage anymore): 2 enemies -> pool 4+2=6.
    let s = neutral();
    addUnit(s, "SHADOW", 0, "TE-049"); // 6 HP
    addUnit(s, "SHADOW", 0, "TE-001"); // 7 HP
    let out = playCards(s, "GUARDIAN", [{ cardId: "TE-040", lane: 0 }]);
    out = resolveCombatStep(out.state);
    // Pool 6 vs [6,7] weakest-first: 6 then 0 -> Yunus dies, Bonbibi full.
    expect(attackPools(out.events)[0]!.data?.amount).toBe(6);
    expect(unitAt(out.state, "SHADOW", 0)).toHaveLength(1);
    expect(unitAt(out.state, "SHADOW", 0)[0]!.hp).toBe(7);

    // One enemy -> no bonus: pool 4.
    s = neutral();
    addUnit(s, "SHADOW", 0, "TE-049"); // 6 HP
    let out2 = playCards(s, "GUARDIAN", [{ cardId: "TE-040", lane: 0 }]);
    out2 = resolveCombatStep(out2.state);
    expect(attackPools(out2.events)[0]!.data?.amount).toBe(4);
    expect(unitAt(out2.state, "SHADOW", 0)[0]!.hp).toBe(2);
  });

  it("TE-041 Fizaan reduces the highest-Attack newly deployed enemy by 2 and deals 1 damage to it", () => {
    // Newly deployed enemy (played by the other side this turn) is targeted.
    let s = neutral();
    const out = commitBoth(
      s,
      [{ cardId: "TE-041", lane: 0 }],
      [{ cardId: "TE-044", lane: 0 }], // newly deployed 6/7
      { stopAfter: "entries" },
    );
    const shakib = findUnitByDef(out.state, "SHADOW", 0, "TE-044")!;
    expect(u(out.state, shakib).attack).toBe(4); // 6 - 2
    expect(u(out.state, shakib).hp).toBe(6); // 7 - 1

    // Old enemies are not targeted.
    s = neutral();
    const oldEnemy = addUnit(s, "SHADOW", 0, "TE-044"); // old, 6/7
    const after = playOne(s, "GUARDIAN", "TE-041", 0);
    expect(u(after, oldEnemy).attack).toBe(6);
    expect(u(after, oldEnemy).hp).toBe(7);

    // Attack floors at 0.
    s = neutral();
    const out3 = commitBoth(
      s,
      [{ cardId: "TE-041", lane: 0 }],
      [{ cardId: "TE-005", lane: 0 }], // newly deployed 1/4
      { stopAfter: "entries" },
    );
    const rokeya = findUnitByDef(out3.state, "SHADOW", 0, "TE-005")!;
    expect(u(out3.state, rokeya).attack).toBe(0);
    expect(u(out3.state, rokeya).hp).toBe(3);
  });});

describe("character abilities — film, television & streaming", () => {
  it("TE-022 Chanchal Rupa copies the printed Attack of the strongest other ally here only when higher", () => {
    let s = neutral();
    addUnit(s, "GUARDIAN", 0, "TE-044"); // printed 6, current 6
    s = playOne(s, "GUARDIAN", "TE-022", 0);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-022")!.attack).toBe(6);

    // Strongest other ally is chosen by current Attack, then its printed Attack is copied.
    s = neutral();
    const weakenedStar = addUnit(s, "GUARDIAN", 0, "TE-044", { attack: 2 });
    addUnit(s, "GUARDIAN", 0, "TE-005"); // current 1, printed 1; weakenedStar's current 2 is higher -> selected
    s = playOne(s, "GUARDIAN", "TE-022", 0);
    expect(u(s, weakenedStar).attack).toBe(2);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-022")!.attack).toBe(6);

    // Printed Attack not higher -> stays 3.
    s = neutral();
    addUnit(s, "GUARDIAN", 0, "TE-048"); // printed 1
    s = playOne(s, "GUARDIAN", "TE-022", 0);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-022")!.attack).toBe(3);

    // No other ally -> stays 3.
    s = neutral();
    s = playOne(s, "GUARDIAN", "TE-022", 0);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-022")!.attack).toBe(3);
  });

  it("TE-024 Moshar Rosh reduces the highest-Attack newly deployed enemy here by 2 (minimum 0)", () => {
    // Newly deployed enemy only.
    let s = neutral();
    const out = commitBoth(
      s,
      [{ cardId: "TE-024", lane: 0 }],
      [{ cardId: "TE-044", lane: 0 }], // newly deployed 6 ATK
      { stopAfter: "entries" },
    );
    const shakib = findUnitByDef(out.state, "SHADOW", 0, "TE-044")!;
    expect(u(out.state, shakib).attack).toBe(4);

    // Old enemy untouched.
    s = neutral();
    const oldEnemy = addUnit(s, "SHADOW", 0, "TE-044"); // 6 ATK
    const after = playOne(s, "GUARDIAN", "TE-024", 0);
    expect(u(after, oldEnemy).attack).toBe(6);

    // Attack floors at 0.
    s = neutral();
    const out3 = commitBoth(
      s,
      [{ cardId: "TE-024", lane: 0 }],
      [{ cardId: "TE-048", lane: 0 }], // newly deployed 1 ATK
      { stopAfter: "entries" },
    );
    const polash = findUnitByDef(out3.state, "SHADOW", 0, "TE-048")!;
    expect(u(out3.state, polash).attack).toBe(0);
  });

  it("TE-042 Nishor launches a 2-damage overflow attack the first time he survives damage", () => {
    // Old Nishor (no allies/enemies changed): Shakiraan hits him for 2 (entry),
    // then the basic pool (3) also hits him; he reacts once with a 2-damage
    // overflow at his lane — hitting the Guardian Shakiraan.
    const s = neutral();
    const nishor = addUnit(s, "SHADOW", 0, "TE-042", { hp: 12 }); // 3/12
    let st = playToEntries(s, "GUARDIAN", [{ cardId: "TE-018", lane: 0 }], {
      energy: 99,
    }).state;
    st = resolveCombatStep(st).state;
    const shakiraan = findUnitByDef(st, "GUARDIAN", 0, "TE-018")!;
    expect(u(st, nishor).hp).toBe(7); // 12 - 2 entry - 3 pool
    expect(u(st, nishor).attack).toBe(3); // no Attack gain anymore
    expect(u(st, nishor).flags["reactionUsed"]).toBe(true);
    expect(u(st, shakiraan).hp).toBe(3); // 5 - 2 overflow

    // Once per match: second surviving damage does not repeat.
    st = forceEndTurn(st).state;
    st = playToEntries(st, "GUARDIAN", [{ cardId: "TE-018", lane: 0 }], {
      energy: 99,
    }).state;
    st = resolveCombatStep(st).state;
    const shakiraan2 = findUnitByDef(st, "GUARDIAN", 0, "TE-018")!;
    expect(u(st, nishor).hp).toBe(2); // 7 - 2 entry - 3 pool
    expect(u(st, shakiraan2).hp).toBe(5); // untouched by a second overflow

    // Lethal damage removes him without a reaction.
    st = forceEndTurn(st).state;
    st = playToEntries(st, "GUARDIAN", [{ cardId: "TE-018", lane: 0 }], {
      energy: 99,
    }).state;
    st = resolveCombatStep(st).state;
    expect(alive(st, nishor)).toBe(false);
  });

  it("TE-042 Nishor's overflow is prevented at Bhashar Alok and reduced by Lal Durg", () => {
    // Lal Durg: the overflow is one damage event against the defending side.
    const s = baseState({ locations: ["TE-L08", "TE-L02", "TE-L07"] });
    const nishor = addUnit(s, "SHADOW", 0, "TE-042", { hp: 12 }); // 3/12
    let st = playToEntries(s, "GUARDIAN", [{ cardId: "TE-018", lane: 0 }], {
      energy: 99,
    }).state;
    st = resolveCombatStep(st).state;
    const shakiraan = findUnitByDef(st, "GUARDIAN", 0, "TE-018")!;
    // Entry 2 damage on Nishor consumed the Shadow ward; the overflow hits the
    // Guardian side's ward: 2 - 2 = 0, ward consumed, no HP loss.
    expect(u(st, nishor).hp).toBe(9); // 12 - 2 entry ward-prevented? No: entry prevented, 12 - 3 pool
    expect(u(st, shakiraan).hp).toBe(5); // overflow fully prevented
    expect(st.lanes[0].location.counters.GUARDIAN).toBe(1);
  });

  it("TE-043 Apurvayan heals the most injured ally at each adjacent lane by 2 HP", () => {
    const s = neutral();
    const lane0Wounded = addUnit(s, "GUARDIAN", 0, "TE-040", { hp: 3 }); // missing 2
    const lane0Newer = addUnit(s, "GUARDIAN", 0, "TE-005"); // full -> invalid target
    const lane2Wounded = addUnit(s, "GUARDIAN", 2, "TE-005", { hp: 1 }); // missing 3 -> most injured
    const lane2Full = addUnit(s, "GUARDIAN", 2, "TE-040"); // full
    const after = playOne(s, "GUARDIAN", "TE-043", 1);
    expect(u(after, lane0Wounded).hp).toBe(5); // 3 + 2
    expect(u(after, lane0Newer).hp).toBe(4); // untouched
    expect(u(after, lane2Wounded).hp).toBe(3); // 1 + 2
    expect(u(after, lane2Full).hp).toBe(5); // untouched
    // Attack is unchanged everywhere.
    expect(u(after, lane0Wounded).attack).toBe(4);
    expect(u(after, lane2Wounded).attack).toBe(1);
  });

  it("TE-044 Shakib Sheraan gives the oldest other ally +1 max/current HP and gains +2 Attack at combat with an enemy", () => {
    // Enemy present: combat pool 6 + 2 = 8; ally gets +1 max/current HP.
    let s = neutral();
    const ally = addUnit(s, "GUARDIAN", 0, "TE-048"); // 1/1
    addUnit(s, "SHADOW", 0, "TE-048");
    const out = playCards(s, "GUARDIAN", [{ cardId: "TE-044", lane: 0 }]);
    const resolved = resolveCombatStep(out.state);
    expect(u(resolved.state, ally).hp).toBe(2);
    expect(u(resolved.state, ally).maxHp).toBe(2);
    const pools = attackPools([...out.events, ...resolved.events]);
    expect(pools).toHaveLength(1);
    expect(pools[0]!.data?.amount).toBe(8); // 6 + 2 combat bonus

    // No enemy -> pool 6; ally still buffed.
    s = neutral();
    const soloAlly = addUnit(s, "GUARDIAN", 0, "TE-048");
    const out2 = playCards(s, "GUARDIAN", [{ cardId: "TE-044", lane: 0 }]);
    const resolved2 = resolveCombatStep(out2.state);
    expect(u(resolved2.state, soloAlly).maxHp).toBe(2);
    expect(attackPools([...out2.events, ...resolved2.events])[0]!.data?.amount).toBe(6);

    // No ally -> no crash; combat bonus still applies with an enemy.
    s = neutral();
    addUnit(s, "SHADOW", 0, "TE-048");
    const out3 = playCards(s, "GUARDIAN", [{ cardId: "TE-044", lane: 0 }]);
    const resolved3 = resolveCombatStep(out3.state);
    expect(attackPools([...out3.events, ...resolved3.events])[0]!.data?.amount).toBe(8);
  });

  it("TE-045 Mehza Noor gives the lowest-current-HP other ally here +3 max and current HP", () => {
    const s = neutral();
    const healthy = addUnit(s, "GUARDIAN", 0, "TE-005"); // 1/4
    const fragile = addUnit(s, "GUARDIAN", 0, "TE-040", { hp: 1 }); // 5 HP -> 1 current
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
    expect(withAdj.players.GUARDIAN.hand).toHaveLength(1);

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

    // No ally anywhere -> no draw.
    s = neutral();
    const alone = playOne(s, "GUARDIAN", "TE-046", 1);
    expect(alone.players.GUARDIAN.deck.length).toBe(deckBefore);
  });

  it("TE-047 Tisha Jhinuk gains +1 max and current HP at end of turn with another ally here, up to +3 total", () => {
    let s = neutral();
    const tisha = addUnit(s, "GUARDIAN", 0, "TE-047"); // 2/4
    addUnit(s, "GUARDIAN", 0, "TE-048");
    s = passTurn(s).state; // end of turn 1
    expect(u(s, tisha).hp).toBe(5);
    expect(u(s, tisha).maxHp).toBe(5);
    s = passTurn(s).state; // end of turn 2
    expect(u(s, tisha).maxHp).toBe(6);
    s = passTurn(s).state; // end of turn 3
    expect(u(s, tisha).maxHp).toBe(7);
    s = passTurn(s).state; // end of turn 4 -> capped
    expect(u(s, tisha).maxHp).toBe(7);
    expect(u(s, tisha).hp).toBe(7);
    expect(u(s, tisha).flags["jewelChorusBonus"]).toBe(3);
    expect(u(s, tisha).attack).toBe(2); // Attack unchanged
  });

  it("TE-047 Tisha Jhinuk gains nothing when alone at end of turn", () => {
    let s = neutral();
    const tisha = addUnit(s, "GUARDIAN", 0, "TE-047");
    s = passTurn(s).state;
    s = passTurn(s).state;
    expect(u(s, tisha).maxHp).toBe(4);
    expect(u(s, tisha).hp).toBe(4);
    expect(u(s, tisha).flags["jewelChorusBonus"]).toBeUndefined();
  });

  it("TE-048 Polash Rong summons a 0/1 blank Echo token here if a slot is free", () => {
    let s = neutral();
    s = playOne(s, "GUARDIAN", "TE-048", 0);
    const units = unitAt(s, "GUARDIAN", 0);
    expect(units).toHaveLength(2);
    const token = units.find((x) => x.definitionId === null)!;
    expect(token.attack).toBe(0);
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
  it("TE-049 Yunus Shunno gives the lowest-HP ally at each other location +1 max HP then heals it by 1", () => {
    const s = neutral();
    const lane0Low = addUnit(s, "GUARDIAN", 0, "TE-048", { hp: 1 }); // 1/1 lowest
    const lane0High = addUnit(s, "GUARDIAN", 0, "TE-040"); // 5 HP
    const lane1Ally = addUnit(s, "GUARDIAN", 1, "TE-048");
    const lane2Wounded = addUnit(s, "GUARDIAN", 2, "TE-040", { hp: 3 }); // lowest
    const after = playOne(s, "GUARDIAN", "TE-049", 1);
    // Lane 0: lowest-HP ally +1 max and current, then heal 1 (missing 0 after gain).
    expect(u(after, lane0Low).hp).toBe(2);
    expect(u(after, lane0Low).maxHp).toBe(2);
    expect(u(after, lane0High).maxHp).toBe(5); // untouched
    // Lane 2: wounded 3/5 -> +1 max/current (4/6) then heal 1 (5/6).
    expect(u(after, lane2Wounded).hp).toBe(5);
    expect(u(after, lane2Wounded).maxHp).toBe(6);
    // Own lane untouched.
    expect(u(after, lane1Ally).maxHp).toBe(1);
    expect(findUnitByDef(after, "GUARDIAN", 1, "TE-049")!.maxHp).toBe(6);
  });

  it("TE-050 Nahid Shikha gives each other newly deployed ally +1 Attack and gains +1 with two or more", () => {
    // Two other allies: both newly deployed? Only ones deployed this turn qualify.
    const s = neutral();
    const out = commitBoth(
      s,
      [
        { cardId: "TE-048", lane: 0 }, // newly deployed
        { cardId: "TE-005", lane: 0 }, // newly deployed
        { cardId: "TE-050", lane: 0 }, // Nahid, deployed last
      ],
      [],
      { stopAfter: "entries" },
    );
    const polash = findUnitByDef(out.state, "GUARDIAN", 0, "TE-048")!;
    const rokeya = findUnitByDef(out.state, "GUARDIAN", 0, "TE-005")!;
    const nahid = findUnitByDef(out.state, "GUARDIAN", 0, "TE-050")!;
    expect(u(out.state, polash).attack).toBe(2); // 1 + 1
    expect(u(out.state, rokeya).attack).toBe(2); // 1 + 1
    expect(u(out.state, nahid).attack).toBe(3); // 2 + 1 (two others present)

    // One other ally (old, not newly deployed) -> no buff, Nahid stays 2.
    let t = neutral();
    const solo = addUnit(t, "GUARDIAN", 0, "TE-048");
    t = playOne(t, "GUARDIAN", "TE-050", 0);
    expect(u(t, solo).attack).toBe(1);
    expect(findUnitByDef(t, "GUARDIAN", 0, "TE-050")!.attack).toBe(2);

    // Zero allies -> self stays 2.
    t = neutral();
    t = playOne(t, "GUARDIAN", "TE-050", 0);
    expect(findUnitByDef(t, "GUARDIAN", 0, "TE-050")!.attack).toBe(2);

    // Old allies count as "present" for the self bonus but gain nothing.
    t = neutral();
    const oldAlly = addUnit(t, "GUARDIAN", 0, "TE-048");
    addUnit(t, "GUARDIAN", 0, "TE-005");
    const after = playOne(t, "GUARDIAN", "TE-050", 0);
    expect(u(after, oldAlly).attack).toBe(1);
    expect(findUnitByDef(after, "GUARDIAN", 0, "TE-050")!.attack).toBe(3);
  });

  it("TE-051 Partho Bakya gives the lowest-HP other ally here +1 max HP then heals it by 1", () => {
    const s = neutral();
    const lowest = addUnit(s, "GUARDIAN", 0, "TE-040", { hp: 2 }); // 2 HP lowest
    const higher = addUnit(s, "GUARDIAN", 0, "TE-005"); // 4 HP
    const after = playOne(s, "GUARDIAN", "TE-051", 0);
    // 2/5 -> +1 max (3/6) -> heal 1 (4/6).
    expect(u(after, lowest).hp).toBe(4);
    expect(u(after, lowest).maxHp).toBe(6);
    expect(u(after, lowest).attack).toBe(4); // Attack unchanged
    expect(u(after, higher).maxHp).toBe(4); // untouched

    // No other ally -> nothing.
    const solo = neutral();
    const only = playOne(solo, "GUARDIAN", "TE-051", 0);
    expect(findUnitByDef(only, "GUARDIAN", 0, "TE-051")!.maxHp).toBe(5);
  });
});

describe("character abilities — music & dance", () => {
  it("TE-017 Tahsaan heals all other allies here by 1 HP (capped at max), not enemies", () => {
    const s = neutral();
    const a = addUnit(s, "GUARDIAN", 0, "TE-048", { hp: 1 }); // 1/1 -> missing 0... use wounded
    const b = addUnit(s, "GUARDIAN", 0, "TE-040", { hp: 2 }); // 5 max, missing 3
    const full = addUnit(s, "GUARDIAN", 0, "TE-005"); // 4/4 full
    const enemy = addUnit(s, "SHADOW", 0, "TE-048", { hp: 1 });
    const after = playOne(s, "GUARDIAN", "TE-017", 0);
    expect(u(after, a).hp).toBe(1); // already full (maxHp 1) -> capped
    expect(u(after, b).hp).toBe(3);
    expect(u(after, full).hp).toBe(4); // unchanged at max
    expect(u(after, enemy).hp).toBe(1); // enemies are not healed
    expect(findUnitByDef(after, "GUARDIAN", 0, "TE-017")!.attack).toBe(2); // own Attack unchanged
  });

  it("TE-052 Pritom Shoor gains +4 Attack at combat when at least two other allies are here", () => {
    // No allies -> pooled 2.
    let s = neutral();
    let out = playCards(s, "GUARDIAN", [{ cardId: "TE-052", lane: 0 }]);
    out = resolveCombatStep(out.state);
    expect(attackPools(out.events)[0]!.data?.amount).toBe(2);

    // One ally -> still 2.
    s = neutral();
    addUnit(s, "GUARDIAN", 0, "TE-048");
    out = playCards(s, "GUARDIAN", [{ cardId: "TE-052", lane: 0 }]);
    out = resolveCombatStep(out.state);
    expect(attackPools(out.events)[0]!.data?.amount).toBe(2);

    // Two allies -> 2 + 4 = 6.
    s = neutral();
    addUnit(s, "GUARDIAN", 0, "TE-048");
    addUnit(s, "GUARDIAN", 0, "TE-048");
    out = playCards(s, "GUARDIAN", [{ cardId: "TE-052", lane: 0 }]);
    out = resolveCombatStep(out.state);
    expect(attackPools(out.events)[0]!.data?.amount).toBe(6);
  });

  it("TE-053 Xefera reduces each newly deployed enemy here by 1 Attack (minimum 0)", () => {
    // Newly deployed enemies are reduced; old ones untouched.
    const s = neutral();
    const oldEnemy = addUnit(s, "SHADOW", 0, "TE-040"); // old, 4
    const after = commitBoth(
      s,
      [{ cardId: "TE-053", lane: 0 }],
      [
        { cardId: "TE-048", lane: 0 }, // newly deployed 1 -> 0
        { cardId: "TE-044", lane: 0 }, // newly deployed 6 -> 5
      ],
      { stopAfter: "entries" },
    );
    const polash = findUnitByDef(after.state, "SHADOW", 0, "TE-048")!;
    const shakib = findUnitByDef(after.state, "SHADOW", 0, "TE-044")!;
    expect(u(after.state, polash).attack).toBe(0);
    expect(u(after.state, shakib).attack).toBe(5);
    expect(u(after.state, oldEnemy).attack).toBe(4);

    // Enemies elsewhere untouched.
    const t = neutral();
    addUnit(t, "SHADOW", 1, "TE-040");
    const out = commitBoth(t, [{ cardId: "TE-053", lane: 0 }], [{ cardId: "TE-048", lane: 0 }], {
      stopAfter: "entries",
    });
    const elsewhere = findUnitByDef(out.state, "SHADOW", 1, "TE-040")!;
    expect(u(out.state, elsewhere).attack).toBe(4);
  });

  it("TE-054 Ridy Nritya moves to the lower-scoring adjacent lane and gains +1 Attack only if moved", () => {
    // Both adjacent scores equal (0) -> left wins ties -> lane 0, gains +1.
    let s = neutral();
    s = playOne(s, "GUARDIAN", "TE-054", 1);
    let ridy = findUnitByDef(s, "GUARDIAN", 0, "TE-054");
    expect(ridy).toBeDefined();
    expect(ridy!.attack).toBe(2);

    // Right lane lower -> moves right, gains +1.
    s = neutral();
    addUnit(s, "GUARDIAN", 0, "TE-005"); // lane 0 HP 4 > lane 2 HP 0
    s = playOne(s, "GUARDIAN", "TE-054", 1);
    ridy = findUnitByDef(s, "GUARDIAN", 2, "TE-054");
    expect(ridy).toBeDefined();
    expect(ridy!.attack).toBe(2);

    // Selected destination (lane 0) is full -> fails without fallback and without +1.
    s = neutral();
    for (let i = 0; i < 4; i++) addUnit(s, "GUARDIAN", 0, "TE-048"); // lane 0 HP 4 (full)
    addUnit(s, "GUARDIAN", 2, "TE-044"); // lane 2 HP 7
    s = playOne(s, "GUARDIAN", "TE-054", 1);
    ridy = findUnitByDef(s, "GUARDIAN", 1, "TE-054");
    expect(ridy).toBeDefined();
    expect(ridy!.attack).toBe(1);

    // From lane 0 the only adjacent lane is lane 1.
    s = neutral();
    s = playOne(s, "GUARDIAN", "TE-054", 0);
    expect(findUnitByDef(s, "GUARDIAN", 1, "TE-054")?.attack).toBe(2);
  });
});

describe("character abilities — digital creators & influencers", () => {
  it("TE-031 Rafsaan Bhoj gives the most injured other ally +1 max HP then heals it by 2; no wounded ally means nothing", () => {
    let s = neutral();
    const hurt = addUnit(s, "GUARDIAN", 0, "TE-040", { hp: 2 }); // 2/5, missing 3
    const healthy = addUnit(s, "GUARDIAN", 0, "TE-048");
    s = playOne(s, "GUARDIAN", "TE-031", 0);
    // +1 max/current (3/6) then heal 2 (5/6).
    expect(u(s, hurt).hp).toBe(5);
    expect(u(s, hurt).maxHp).toBe(6);
    expect(u(s, hurt).attack).toBe(4); // Attack unchanged
    expect(u(s, healthy).attack).toBe(1);
    expect(u(s, healthy).hp).toBe(1);
    expect(u(s, healthy).maxHp).toBe(1);

    // No wounded ally -> nothing.
    s = neutral();
    const full = addUnit(s, "GUARDIAN", 0, "TE-040");
    s = playOne(s, "GUARDIAN", "TE-031", 0);
    expect(u(s, full).hp).toBe(5);
    expect(u(s, full).maxHp).toBe(5);
  });

  it("TE-029 Nadir Pathik moves himself to the lower-scoring adjacent lane with space, left wins ties", () => {
    // Lane 0, lane 1 empty -> moves right.
    let s = neutral();
    s = playOne(s, "GUARDIAN", "TE-029", 0);
    expect(findUnitByDef(s, "GUARDIAN", 1, "TE-029")?.attack).toBe(3);

    // Lane 1, both adjacent lanes equal (0) -> left wins ties -> lane 0.
    s = neutral();
    s = playOne(s, "GUARDIAN", "TE-029", 1);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-029")).toBeDefined();

    // Lane 1, lane 2 lower -> lane 2.
    s = neutral();
    addUnit(s, "GUARDIAN", 0, "TE-005"); // lane 0 HP 4
    s = playOne(s, "GUARDIAN", "TE-029", 1);
    expect(findUnitByDef(s, "GUARDIAN", 2, "TE-029")).toBeDefined();

    // Selected destination full -> stays in origin lane.
    s = neutral();
    for (let i = 0; i < 4; i++) addUnit(s, "GUARDIAN", 1, "TE-048");
    s = playOne(s, "GUARDIAN", "TE-029", 0);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-029")?.attack).toBe(3);
  });

  it("TE-027 Ayman Shikkha draws 1 card; empty deck draws nothing", () => {
    const s = neutral();
    const deckBefore = s.players.GUARDIAN.deck.length;
    const after = playOne(s, "GUARDIAN", "TE-027", 0);
    expect(after.players.GUARDIAN.deck.length).toBe(deckBefore - 1);
    expect(after.players.GUARDIAN.hand).toHaveLength(1);

    const empty = neutral();
    empty.players.GUARDIAN.deck = [];
    const dry = playOne(empty, "GUARDIAN", "TE-027", 0);
    expect(dry.players.GUARDIAN.hand).toHaveLength(0);
  });

  it("TE-028 Muneira gives the oldest other newly deployed ally here +2 Attack", () => {
    // Newly deployed ally (played by the same side this turn) is buffed.
    const s = neutral();
    const out = playToEntries(s, "GUARDIAN", [{ cardId: "TE-048", lane: 0 }, { cardId: "TE-028", lane: 0 }], {
      energy: 99,
    }).state;
    const polash = findUnitByDef(out, "GUARDIAN", 0, "TE-048")!;
    expect(u(out, polash).attack).toBe(3); // 1 + 2

    // Old allies are not targeted.
    const t = neutral();
    const oldAlly = addUnit(t, "GUARDIAN", 0, "TE-048"); // 1 ATK
    const after = playOne(t, "GUARDIAN", "TE-028", 0);
    expect(u(after, oldAlly).attack).toBe(1);

    // Newest ally is skipped even when newly deployed.
    const u2 = neutral();
    const out2 = playToEntries(
      u2,
      "GUARDIAN",
      [{ cardId: "TE-048", lane: 0 }, { cardId: "TE-005", lane: 0 }, { cardId: "TE-028", lane: 0 }],
      { energy: 99 },
    ).state;
    const newest = findUnitByDef(out2, "GUARDIAN", 0, "TE-005")!;
    const oldest = findUnitByDef(out2, "GUARDIAN", 0, "TE-048")!;
    expect(u(out2, newest).attack).toBe(1);
    expect(u(out2, oldest).attack).toBe(3);
  });

  it("TE-032 Prottoy Natok reduces the newest newly deployed enemy here by 3 Attack (minimum 0)", () => {
    // Newly deployed enemy (played by the other side this turn) is targeted.
    let s = neutral();
    const out = commitBoth(
      s,
      [{ cardId: "TE-032", lane: 0 }],
      [{ cardId: "TE-044", lane: 0 }], // newly deployed 6 -> 3
      { stopAfter: "entries" },
    );
    const shakib = findUnitByDef(out.state, "SHADOW", 0, "TE-044")!;
    expect(u(out.state, shakib).attack).toBe(3);

    // Old enemies are not targeted.
    s = neutral();
    const oldEnemy = addUnit(s, "SHADOW", 0, "TE-044"); // 6
    const after = playOne(s, "GUARDIAN", "TE-032", 0);
    expect(u(after, oldEnemy).attack).toBe(6);

    // Attack floors at 0.
    s = neutral();
    const out3 = commitBoth(
      s,
      [{ cardId: "TE-032", lane: 0 }],
      [{ cardId: "TE-048", lane: 0 }], // newly deployed 1 -> 0
      { stopAfter: "entries" },
    );
    const polash = findUnitByDef(out3.state, "SHADOW", 0, "TE-048")!;
    expect(u(out3.state, polash).attack).toBe(0);
  });

  it("TE-033 Raba Jhakanaka gives the lowest-HP other ally here +2 Attack only if an enemy is present", () => {
    // Enemy present -> lowest-HP other ally gets +2 Attack.
    let s = neutral();
    const lowHp = addUnit(s, "GUARDIAN", 0, "TE-005"); // 4 HP
    const highHp = addUnit(s, "GUARDIAN", 0, "TE-040"); // 5 HP
    addUnit(s, "SHADOW", 0, "TE-048");
    s = playOne(s, "GUARDIAN", "TE-033", 0);
    expect(u(s, lowHp).attack).toBe(3); // lowest HP wins (not weakest Attack)
    expect(u(s, highHp).attack).toBe(4);

    // No enemy -> no buff.
    s = neutral();
    const noEnemyAlly = addUnit(s, "GUARDIAN", 0, "TE-005");
    s = playOne(s, "GUARDIAN", "TE-033", 0);
    expect(u(s, noEnemyAlly).attack).toBe(1);

    // Enemy present but no other ally -> nothing happens.
    s = neutral();
    addUnit(s, "SHADOW", 0, "TE-048");
    s = playOne(s, "GUARDIAN", "TE-033", 0);
    expect(findUnitByDef(s, "GUARDIAN", 0, "TE-033")!.attack).toBe(2);
  });

  it("tokens are blank 0/1 Echoes with no entry effect and are never newly deployed targets", () => {
    let s = neutral();
    const polash = addUnit(s, "GUARDIAN", 0, "TE-048"); // old ally
    const token = addToken(s, "GUARDIAN", 0);
    s = playOne(s, "GUARDIAN", "TE-028", 0);
    expect(u(s, polash).attack).toBe(1); // old ally not targeted (newly deployed only)
    expect(u(s, token).attack).toBe(0); // token untouched
    expect(u(s, token).definitionId).toBeNull();
  });
});
