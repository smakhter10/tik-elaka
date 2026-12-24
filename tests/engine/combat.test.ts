import { describe, expect, it } from "vitest";
import type { CardInstance, GameEvent, MatchState } from "../../src/engine/types";
import { findUnit } from "../../src/engine/helpers";
import { resolveNext } from "../../src/engine/gameEngine";
import { getLaneScores, resolveFinalScores } from "../../src/engine/scoring";
import {
  NEUTRAL_LOCATIONS,
  addToken,
  addUnit,
  baseState,
  commitBoth,
  eventsOfType,
  findUnitByDef,
  playCards as playToEntries,
  resolveCombatStep,
  resolveTurn,
  unitAt,
} from "../helpers";

/** Play through the real command path and run automatic combat (stops before EOT). */
function playCards(
  state: MatchState,
  side: "GUARDIAN" | "SHADOW",
  plays: Array<{ cardId: string; lane: 0 | 1 | 2 }>,
  opts: { energy?: number } = {},
) {
  return playToEntries(state, side, plays, { ...opts, resolveCombat: true });
}

function neutral(opts: Parameters<typeof baseState>[0] = {}): MatchState {
  return baseState({ locations: NEUTRAL_LOCATIONS, ...opts });
}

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

function basicDamageEvents(events: GameEvent[]): GameEvent[] {
  return eventsOfType(events, "DAMAGE_DEALT").filter(
    (e) => e.data?.reason === "basic-combat",
  );
}

function basicRemovals(events: GameEvent[]): GameEvent[] {
  return eventsOfType(events, "CHARACTER_REMOVED").filter(
    (e) => e.data?.cause === "basic-combat",
  );
}

function attackPools(events: GameEvent[]): GameEvent[] {
  return eventsOfType(events, "ATTACK_POOL");
}

/* ================================================================== */
/* Deployment staging (§4.3-§4.4)                                      */
/* ================================================================== */

describe("Combat V2 staging — placements before entry abilities", () => {
  it("places both sides' committed cards before any entry ability resolves", () => {
    const s = neutral();
    const placed = commitBoth(
      s,
      [{ cardId: "TE-027", lane: 0 }], // Ayman: draw 1
      [{ cardId: "TE-004", lane: 0 }], // Pritila: direct damage 3 (v1)
      { stopAfter: "placements" },
    );

    // Both cards are on the board, with no ability resolved yet.
    const guardian = findUnitByDef(placed.state, "GUARDIAN", 0, "TE-027")!;
    const shadow = findUnitByDef(placed.state, "SHADOW", 0, "TE-004")!;
    expect(guardian).toBeDefined();
    expect(shadow).toBeDefined();
    expect(guardian.deploymentSequence).toBeLessThan(shadow.deploymentSequence);
    expect(guardian.deploymentTurn).toBe(1);
    expect(shadow.deploymentTurn).toBe(1);
    expect(guardian.origin).toBe("HAND");
    expect(shadow.origin).toBe("HAND");
    expect(placed.state.pendingEntries.map((e) => e.instanceId)).toEqual([
      guardian.instanceId,
      shadow.instanceId,
    ]);
    expect(eventsOfType(placed.events, "ABILITY_TRIGGERED")).toHaveLength(0);
    expect(
      eventsOfType(placed.events, "CARD_DEPLOYED").map((e) => e.actor),
    ).toEqual(["GUARDIAN", "SHADOW"]);
    // Ayman's draw has not happened yet.
    expect(placed.state.players.GUARDIAN.hand).toHaveLength(0);

    // First pending entry (Ayman, oldest placement): draws 1, Pritila has not
    // damaged him yet because her entry is still pending.
    const step1 = resolveNext(placed.state);
    expect(step1.state.pendingEntries).toHaveLength(1);
    expect(step1.state.players.GUARDIAN.hand).toHaveLength(1);
    expect(u(step1.state, guardian).hp).toBe(2);
    expect(
      eventsOfType(step1.events, "ABILITY_TRIGGERED").map((e) => e.data?.ability),
    ).toEqual(["Quick Lesson"]);

    // Second pending entry (Pritila): her direct damage destroys Ayman.
    const step2 = resolveNext(step1.state);
    expect(step2.state.pendingEntries).toHaveLength(0);
    expect(alive(step2.state, guardian)).toBe(false);
    expect(u(step2.state, shadow).hp).toBe(3);
    expect(
      eventsOfType(step2.events, "ABILITY_TRIGGERED").map((e) => e.data?.ability),
    ).toEqual(["Break the Siege"]);
  });
});

/* ================================================================== */
/* Basic attack eligibility (§5)                                       */
/* ================================================================== */

describe("Combat V2 basic attack eligibility", () => {
  it("wastes the whole pool into an empty opposing lane but keeps its HP contribution", () => {
    const s = neutral();
    const bystander = addUnit(s, "SHADOW", 1, "TE-048"); // old 1/1 in lane 2
    const out = playCards(s, "GUARDIAN", [{ cardId: "TE-040", lane: 0 }]);
    const taskin = findUnitByDef(out.state, "GUARDIAN", 0, "TE-040")!;

    const pools = attackPools(out.events);
    expect(pools).toHaveLength(1);
    expect(pools[0]!.data?.lane).toBe(0);
    expect(pools[0]!.data?.amount).toBe(4);
    expect(pools[0]!.data?.discarded).toBe(4);
    expect(pools[0]!.data?.attackerIds).toEqual([taskin.instanceId]);
    expect(basicDamageEvents(out.events)).toHaveLength(0);
    expect(basicRemovals(out.events)).toHaveLength(0);

    // HP still counts for the lane score; no damage reached the other lane.
    expect(u(out.state, taskin).hp).toBe(5);
    expect(u(out.state, bystander).hp).toBe(1);
    const scores = getLaneScores(out.state);
    expect(scores.GUARDIAN[0]).toBe(5);
    expect(scores.SHADOW[0]).toBe(0);
    expect(scores.SHADOW[1]).toBe(1);
  });

  it("never lets older units attack, even with high current Attack", () => {
    const s = neutral();
    const oldGuardian = addUnit(s, "GUARDIAN", 0, "TE-040", {
      attack: 9,
      deploymentTurn: s.turn - 1,
    });
    const oldShadow = addUnit(s, "SHADOW", 0, "TE-048");
    const out = commitBoth(s, [], []);

    expect(attackPools(out.events)).toHaveLength(0);
    expect(basicDamageEvents(out.events)).toHaveLength(0);
    expect(u(out.state, oldGuardian).hp).toBe(5);
    expect(u(out.state, oldShadow).hp).toBe(1);
  });

  it("does not grant attack eligibility to an older unit moved by an entry ability", () => {
    const s = neutral();
    const oldGuardian = addUnit(s, "GUARDIAN", 0, "TE-040"); // 4/5, old
    const oldShadow = addUnit(s, "SHADOW", 1, "TE-048"); // 1/1, old
    const out = playCards(s, "GUARDIAN", [{ cardId: "TE-021", lane: 0 }]);
    const sabina = findUnitByDef(out.state, "GUARDIAN", 0, "TE-021")!;

    // Sabina moved the oldest other ally (old Taskin) right into lane 2.
    expect(u(out.state, oldGuardian).lane).toBe(1);
    expect(eventsOfType(out.events, "CHARACTER_MOVED")).toHaveLength(1);

    // Only Sabina's lane-1 pool exists; the moved old unit did not attack.
    const pools = attackPools(out.events);
    expect(pools).toHaveLength(1);
    expect(pools[0]!.data?.lane).toBe(0);
    expect(pools[0]!.data?.attackerIds).toEqual([sabina.instanceId]);
    expect(pools[0]!.data?.discarded).toBe(3);
    expect(basicDamageEvents(out.events)).toHaveLength(0);
    expect(u(out.state, oldShadow).hp).toBe(1);
  });

  it("attacks once with a newly hand-deployed character", () => {
    const s = neutral();
    const target = addUnit(s, "SHADOW", 0, "TE-049"); // old 2/6
    const out = playCards(s, "GUARDIAN", [{ cardId: "TE-022", lane: 0 }]);
    const chanchal = findUnitByDef(out.state, "GUARDIAN", 0, "TE-022")!;

    const pools = attackPools(out.events);
    expect(pools).toHaveLength(1);
    expect(pools[0]!.data?.amount).toBe(3);
    expect(pools[0]!.data?.attackerIds).toEqual([chanchal.instanceId]);

    // Exactly one hit of 3: the 6-HP target drops to 3, not 0.
    const hits = basicDamageEvents(out.events);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.data?.amount).toBe(3);
    expect(u(out.state, target).hp).toBe(3);
    expect(u(out.state, chanchal).hp).toBe(5);
  });

  it("pools multiple hand-deployed attackers per lane without spilling across lanes", () => {
    const s = neutral();
    const target = addUnit(s, "SHADOW", 0, "TE-001"); // old 3/7
    const otherLane = addUnit(s, "SHADOW", 1, "TE-048"); // old 1/1
    const out = playCards(s, "GUARDIAN", [
      { cardId: "TE-022", lane: 0 }, // 3 ATK
      { cardId: "TE-020", lane: 0 }, // 3 ATK (no bonus: another ally is here)
    ]);
    const chanchal = findUnitByDef(out.state, "GUARDIAN", 0, "TE-022")!;
    const tamiraan = findUnitByDef(out.state, "GUARDIAN", 0, "TE-020")!;

    const pools = attackPools(out.events);
    expect(pools).toHaveLength(1);
    expect(pools[0]!.data?.lane).toBe(0);
    expect(pools[0]!.data?.amount).toBe(6);
    expect(pools[0]!.data?.attackerIds).toEqual([
      chanchal.instanceId,
      tamiraan.instanceId,
    ]);
    expect(u(out.state, target).hp).toBe(1);
    expect(u(out.state, otherLane).hp).toBe(1);
  });

  it("excludes a character destroyed by direct entry damage before combat", () => {
    const s = neutral();
    const out = commitBoth(
      s,
      [{ cardId: "TE-027", lane: 0 }], // Ayman 1 ATK / 2 HP
      [{ cardId: "TE-004", lane: 0 }], // Pritila kills Ayman on entry (3 dmg v1 / 2 dmg v2)
    );
    const ayman = out.state.removed.find((r) => r.definitionId === "TE-027")!;
    const pritila = findUnitByDef(out.state, "SHADOW", 0, "TE-004")!;

    expect(alive(out.state, ayman)).toBe(false);
    expect(
      eventsOfType(out.events, "CHARACTER_REMOVED").find(
        (e) => e.targetIds?.[0] === ayman.instanceId,
      )?.data?.cause,
    ).toBe("damage");

    // No Guardian pool; Shadow's pool went into an empty opposing lane.
    const pools = attackPools(out.events);
    expect(pools.filter((p) => p.actor === "GUARDIAN")).toHaveLength(0);
    expect(pools).toHaveLength(1);
    expect(pools[0]!.actor).toBe("SHADOW");
    expect(pools[0]!.data?.discarded).toBe(3);
    expect(u(out.state, pritila).hp).toBe(3);

    // The death happened before any combat attack event.
    const removalIndex = out.events.findIndex(
      (e) => e.type === "CHARACTER_REMOVED" && e.targetIds?.[0] === ayman.instanceId,
    );
    const firstPoolIndex = out.events.findIndex((e) => e.type === "ATTACK_POOL");
    expect(removalIndex).toBeGreaterThanOrEqual(0);
    expect(removalIndex).toBeLessThan(firstPoolIndex);
  });

  it("lets a newly deployed unit that moved attack at its final location", () => {
    const s = neutral();
    addUnit(s, "GUARDIAN", 0, "TE-040"); // old 4/5 makes lane 1 the higher-score adjacent lane
    const shadowLeft = addUnit(s, "SHADOW", 0, "TE-048"); // old 1/1
    const shadowRight = addUnit(s, "SHADOW", 2, "TE-048"); // old 1/1
    const out = playCards(s, "GUARDIAN", [{ cardId: "TE-054", lane: 1 }]);
    const ridy = findUnitByDef(out.state, "GUARDIAN", 2, "TE-054")!;

    // Ridy's entry moved herself from lane 2 to lane 3 (lane index 2).
    expect(ridy.lane).toBe(2);
    expect(eventsOfType(out.events, "CHARACTER_MOVED")).toHaveLength(1);

    const pools = attackPools(out.events);
    expect(pools).toHaveLength(1);
    expect(pools[0]!.data?.lane).toBe(2);
    expect(pools[0]!.data?.attackerIds).toEqual([ridy.instanceId]);
    expect(alive(out.state, shadowRight)).toBe(false);
    expect(u(out.state, shadowLeft).hp).toBe(1);
  });

  it("summons a token that contributes HP but no basic attack", () => {
    const s = neutral();
    const target = addUnit(s, "SHADOW", 0, "TE-001"); // old 3/7
    const out = playCards(s, "GUARDIAN", [{ cardId: "TE-048", lane: 0 }]); // Polash 1/1
    const polash = findUnitByDef(out.state, "GUARDIAN", 0, "TE-048")!;
    const token = unitAt(out.state, "GUARDIAN", 0).find((x) => x.definitionId === null)!;
    expect(token).toBeDefined();

    expect(token.origin).toBe("SUMMON");
    expect(token.definitionId).toBeNull();
    expect(token.hp).toBe(1);
    expect(eventsOfType(out.events, "TOKEN_SUMMONED")).toHaveLength(1);

    // Only Polash's 1 Attack forms the pool; the token adds 1 HP to the score.
    const pools = attackPools(out.events);
    expect(pools).toHaveLength(1);
    expect(pools[0]!.data?.amount).toBe(1);
    expect(pools[0]!.data?.attackerIds).toEqual([polash.instanceId]);
    expect(u(out.state, target).hp).toBe(6);
    expect(getLaneScores(out.state).GUARDIAN[0]).toBe(2);
  });

  it("does not let a summoned token attack even with positive Attack", () => {
    const s = neutral();
    addToken(s, "GUARDIAN", 0, { attack: 4, deploymentTurn: s.turn });
    const oldShadow = addUnit(s, "SHADOW", 0, "TE-048");
    const out = commitBoth(s, [], []);

    expect(attackPools(out.events)).toHaveLength(0);
    expect(basicDamageEvents(out.events)).toHaveLength(0);
    expect(u(out.state, oldShadow).hp).toBe(1);
  });
});

/* ================================================================== */
/* Weakest-first overflow and simultaneous combat (§6)                 */
/* ================================================================== */

describe("Combat V2 weakest-first overflow", () => {
  it("6 damage into [2,4,6] HP destroys the 2 and 4 HP defenders and leaves 6 HP", () => {
    const s = neutral();
    const weak = addUnit(s, "SHADOW", 0, "TE-039", { hp: 2 });
    const middle = addUnit(s, "SHADOW", 0, "TE-043", { hp: 4 });
    const sturdy = addUnit(s, "SHADOW", 0, "TE-049", { hp: 6 });

    const out = playCards(s, "GUARDIAN", [
      { cardId: "TE-022", lane: 0 }, // 3 ATK
      { cardId: "TE-020", lane: 0 }, // 3 ATK
    ]);

    expect(alive(out.state, weak)).toBe(false);
    expect(alive(out.state, middle)).toBe(false);
    expect(alive(out.state, sturdy)).toBe(true);
    expect(u(out.state, sturdy).hp).toBe(6);

    const hits = basicDamageEvents(out.events);
    expect(hits.map((e) => e.data?.amount)).toEqual([2, 4]);
    expect(hits.map((e) => e.targetIds?.[0])).toEqual([
      weak.instanceId,
      middle.instanceId,
    ]);
    expect(basicRemovals(out.events)).toHaveLength(2);
    expect(getLaneScores(out.state).SHADOW[0]).toBe(6);
    expect(getLaneScores(out.state).GUARDIAN[0]).toBe(9);
  });

  it("15 damage into [2,4,6] HP destroys all three and discards 3 excess damage", () => {
    const s = neutral();
    addUnit(s, "SHADOW", 0, "TE-039", { hp: 2 });
    addUnit(s, "SHADOW", 0, "TE-043", { hp: 4 });
    addUnit(s, "SHADOW", 0, "TE-049", { hp: 6 });
    addUnit(s, "GUARDIAN", 0, "TE-048", {
      attack: 15,
      deploymentTurn: s.turn,
      origin: "HAND",
    });

    const out = commitBoth(s, [], []);
    expect(unitAt(out.state, "SHADOW", 0)).toHaveLength(0);
    expect(basicRemovals(out.events)).toHaveLength(3);

    const pool = attackPools(out.events)[0]!;
    expect(pool.data?.amount).toBe(15);
    expect(pool.data?.discarded).toBe(3);
    const hits = basicDamageEvents(out.events);
    expect(hits.map((e) => e.data?.amount)).toEqual([2, 4, 6]);
    expect(hits.reduce((sum, e) => sum + Number(e.data?.amount ?? 0), 0)).toBe(12);
    expect(getLaneScores(out.state).SHADOW[0]).toBe(0);
  });

  it("breaks equal-HP ties by oldest deployment sequence", () => {
    const s = neutral();
    const older = addUnit(s, "SHADOW", 0, "TE-043", { hp: 3 });
    const newer = addUnit(s, "SHADOW", 0, "TE-049", { hp: 3 });
    expect(older.deploymentSequence).toBeLessThan(newer.deploymentSequence);

    const out = playCards(s, "GUARDIAN", [{ cardId: "TE-022", lane: 0 }]); // 3 ATK
    expect(alive(out.state, older)).toBe(false);
    expect(alive(out.state, newer)).toBe(true);
    expect(u(out.state, newer).hp).toBe(3);
    const removal = basicRemovals(out.events);
    expect(removal).toHaveLength(1);
    expect(removal[0]!.targetIds).toEqual([older.instanceId]);
  });
});

describe("Combat V2 simultaneous resolution", () => {
  it("3 ATK / 5 HP against 2 ATK / 4 HP yields 3 HP and 1 HP", () => {
    const s = neutral();
    const out = commitBoth(s, [{ cardId: "TE-022", lane: 0 }], [{ cardId: "TE-043", lane: 0 }]);
    const guardian = findUnitByDef(out.state, "GUARDIAN", 0, "TE-022")!;
    const shadow = findUnitByDef(out.state, "SHADOW", 0, "TE-043")!;

    expect(u(out.state, guardian).hp).toBe(3);
    expect(u(out.state, shadow).hp).toBe(1);
    expect(basicRemovals(out.events)).toHaveLength(0);

    const pools = attackPools(out.events);
    expect(pools).toHaveLength(2);
    expect(pools.find((p) => p.actor === "GUARDIAN")!.data?.amount).toBe(3);
    expect(pools.find((p) => p.actor === "SHADOW")!.data?.amount).toBe(2);
    expect(basicDamageEvents(out.events)).toHaveLength(2);
    expect(eventsOfType(out.events, "DAMAGE_PREVENTED")).toHaveLength(0);

    // Score equals post-combat current HP, not Attack.
    const scores = getLaneScores(out.state);
    expect(scores.GUARDIAN[0]).toBe(3);
    expect(scores.SHADOW[0]).toBe(1);
  });

  it("applies both sides' HP deltas before removing mutually destroyed characters", () => {
    const s = neutral();
    // Two Shakiraans: each deals 2 direct damage on entry (both drop 5 -> 3 HP),
    // then each contributes its 3 Attack even though both die together.
    const out = commitBoth(
      s,
      [{ cardId: "TE-018", lane: 0 }],
      [{ cardId: "TE-018", lane: 0 }],
      { stopAfter: "entries" },
    );
    expect(getLaneScores(out.state).GUARDIAN[0]).toBe(3);
    expect(getLaneScores(out.state).SHADOW[0]).toBe(3);

    const combat = resolveCombatStep(out.state);
    const events = [...out.events, ...combat.events];
    expect(unitAt(combat.state, "GUARDIAN", 0)).toHaveLength(0);
    expect(unitAt(combat.state, "SHADOW", 0)).toHaveLength(0);

    const hits = basicDamageEvents(combat.events);
    expect(hits.map((e) => e.data?.amount).sort()).toEqual([3, 3]);
    expect(hits.map((e) => e.actor).sort()).toEqual(["GUARDIAN", "SHADOW"]);

    const removals = basicRemovals(combat.events);
    expect(removals).toHaveLength(2);

    // Encoded events: pooled attacks, then both HP deltas, then both deaths.
    const lastHitIndex = events.map((e) => e.type === "DAMAGE_DEALT").lastIndexOf(true);
    const firstRemovalIndex = events.findIndex(
      (e) => e.type === "CHARACTER_REMOVED" && e.data?.cause === "basic-combat",
    );
    expect(lastHitIndex).toBeLessThan(firstRemovalIndex);
    expect(getLaneScores(combat.state).GUARDIAN[0]).toBe(0);
    expect(getLaneScores(combat.state).SHADOW[0]).toBe(0);
  });

  it("awarded lane results follow post-combat HP", () => {
    const s = revealed(["TE-L01", "TE-L03", "TE-L04"]);
    const out = commitBoth(s, [{ cardId: "TE-022", lane: 0 }], [{ cardId: "TE-043", lane: 0 }]);
    const result = resolveFinalScores(out.state);
    expect(result.lanes[0].guardianBaseScore).toBe(3);
    expect(result.lanes[0].shadowBaseScore).toBe(1);
    expect(result.lanes[0].claimedBy).toBe("GUARDIAN");
    expect(result.lanes[1].claimedBy).toBe("NEUTRAL");
    expect(result.lanes[2].claimedBy).toBe("NEUTRAL");
    expect(result.winner).toBe("GUARDIAN");
    expect(result.claimed).toEqual({ GUARDIAN: 1, SHADOW: 0 });
  });
});

/* ================================================================== */
/* Prevention, reactions, and turn-6 resolution (§7)                   */
/* ================================================================== */

describe("Combat V2 prevention — Lal Durg (TE-L08)", () => {
  it("reduces the first positive pool against a side by 2 before allocation", () => {
    const s = revealed(["TE-L08", "TE-L02", "TE-L07"]);
    const defender = addUnit(s, "SHADOW", 0, "TE-043"); // old 2/4
    const out = playCards(s, "GUARDIAN", [{ cardId: "TE-022", lane: 0 }]); // 3 ATK

    // 3 - 2 = 1 actual damage to the single defender.
    expect(u(out.state, defender).hp).toBe(3);
    expect(out.state.lanes[0].location.counters.SHADOW).toBe(1);
    expect(out.state.lanes[0].location.counters.GUARDIAN).toBe(0);

    const pools = attackPools(out.events);
    expect(pools[0]!.data?.prevented).toBe(2);
    const prevented = eventsOfType(out.events, "DAMAGE_PREVENTED");
    expect(prevented).toHaveLength(1);
    expect(prevented[0]!.data).toMatchObject({
      location: "TE-L08",
      pool: true,
      defenderSide: "SHADOW",
      amount: 3,
      prevented: 2,
    });
    const hits = basicDamageEvents(out.events);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.data?.amount).toBe(1);
  });

  it("tracks each side's ward independently", () => {
    const s = revealed(["TE-L08", "TE-L02", "TE-L07"]);
    const guardianDefender = addUnit(s, "GUARDIAN", 0, "TE-043"); // old 2/4
    const out = playCards(s, "SHADOW", [{ cardId: "TE-022", lane: 0 }]); // 3 ATK

    expect(u(out.state, guardianDefender).hp).toBe(3);
    expect(out.state.lanes[0].location.counters.GUARDIAN).toBe(1);
    expect(out.state.lanes[0].location.counters.SHADOW).toBe(0);
  });

  it("is consumed even when the pool is fully reduced to zero", () => {
    const s = revealed(["TE-L08", "TE-L02", "TE-L07"]);
    const nishor = addUnit(s, "SHADOW", 0, "TE-042"); // old 3/6
    const out = playCards(s, "GUARDIAN", [{ cardId: "TE-027", lane: 0 }]); // 1 ATK

    expect(out.state.lanes[0].location.counters.SHADOW).toBe(1);
    expect(u(out.state, nishor).hp).toBe(6);
    expect(u(out.state, nishor).attack).toBe(3);
    expect(u(out.state, nishor).flags["reactionUsed"]).toBeUndefined();
    expect(basicDamageEvents(out.events)).toHaveLength(0);
    expect(eventsOfType(out.events, "DAMAGE_PREVENTED")).toHaveLength(1);
  });

  it("is not consumed by an attack into an empty opposing lane", () => {
    let s = revealed(["TE-L08", "TE-L02", "TE-L07"]);
    const bystander = addUnit(s, "SHADOW", 1, "TE-048");
    let out = playCards(s, "GUARDIAN", [{ cardId: "TE-022", lane: 0 }]); // 3 ATK, lane 1 empty for Shadow
    expect(attackPools(out.events)[0]!.data?.discarded).toBe(3);
    expect(out.state.lanes[0].location.counters.SHADOW).toBe(0);
    expect(u(out.state, bystander).hp).toBe(1);

    // Next turn the ward is still available for the first positive pool.
    s = resolveTurn(out.state).state;
    expect(s.phase).toBe("PLAN");
    const defender = addUnit(s, "SHADOW", 0, "TE-049"); // 6 HP
    out = playCards(s, "GUARDIAN", [{ cardId: "TE-022", lane: 0 }]);
    expect(out.state.lanes[0].location.counters.SHADOW).toBe(1);
    expect(u(out.state, defender).hp).toBe(5);
    expect(basicDamageEvents(out.events)[0]!.data?.amount).toBe(1);
  });
});

describe("Combat V2 prevention — Bhashar Alok (TE-L09) and reactions", () => {
  it("prevents all pooled basic damage at Bhashar Alok and triggers no reaction", () => {
    const s = revealed(["TE-L09", "TE-L02", "TE-L07"]);
    const nishor = addUnit(s, "SHADOW", 0, "TE-042"); // old 3/6
    const out = playCards(s, "GUARDIAN", [{ cardId: "TE-022", lane: 0 }]); // 3 ATK

    const pools = attackPools(out.events);
    expect(pools).toHaveLength(1);
    expect(pools[0]!.data?.amount).toBe(3);
    expect(pools[0]!.data?.prevented).toBe(3);
    expect(basicDamageEvents(out.events)).toHaveLength(0);

    const prevented = eventsOfType(out.events, "DAMAGE_PREVENTED");
    expect(prevented).toHaveLength(1);
    expect(prevented[0]!.data).toMatchObject({
      location: "TE-L09",
      pool: true,
      defenderSide: "SHADOW",
      amount: 3,
      prevented: 3,
    });

    expect(u(out.state, nishor).hp).toBe(6);
    expect(u(out.state, nishor).attack).toBe(3);
    expect(u(out.state, nishor).flags["reactionUsed"]).toBeUndefined();
    expect(
      eventsOfType(out.events, "ABILITY_TRIGGERED").filter(
        (e) => e.data?.trigger === "ON_DAMAGE_SURVIVED",
      ),
    ).toHaveLength(0);
  });

  it("triggers reactions once after the full basic batch, including after batch deaths", () => {
    const s = neutral();
    const shadowFragile = addUnit(s, "SHADOW", 0, "TE-040", { hp: 4 });
    const nishor = addUnit(s, "SHADOW", 0, "TE-042"); // old 3/6
    const out = playCards(s, "GUARDIAN", [{ cardId: "TE-044", lane: 0 }]);
    // Shakib is 6 ATK base +2 with an enemy present = 8 (v1 and v2 agree here).
    const pools = attackPools(out.events);
    expect(pools).toHaveLength(1);
    expect(pools[0]!.data?.amount).toBe(8);

    // Pool 8: 4 to the weakest (dies), 4 to Nishor (6 -> 2, survives and reacts).
    expect(alive(out.state, shadowFragile)).toBe(false);
    expect(u(out.state, nishor).hp).toBe(2);
    expect(u(out.state, nishor).flags["reactionUsed"]).toBe(true);

    const hits = basicDamageEvents(out.events);
    expect(hits.map((e) => e.targetIds?.[0])).toEqual([
      shadowFragile.instanceId,
      nishor.instanceId,
    ]);
    expect(basicRemovals(out.events)).toHaveLength(1);

    const reactionIndex = out.events.findIndex(
      (e) => e.type === "ABILITY_TRIGGERED" && e.data?.ability === "Second Act",
    );
    const lastHitIndex = out.events
      .map(
        (e) =>
          e.type === "DAMAGE_DEALT" && (e.data as { reason?: string })?.reason === "basic-combat",
      )
      .lastIndexOf(true);
    const removalIndex = out.events.findIndex(
      (e) => e.type === "CHARACTER_REMOVED" && e.data?.cause === "basic-combat",
    );
    expect(reactionIndex).toBeGreaterThan(lastHitIndex);
    expect(reactionIndex).toBeGreaterThan(removalIndex);
  });

  it("does not trigger a reaction for a unit destroyed in the basic batch", () => {
    const s = neutral();
    const nishor = addUnit(s, "SHADOW", 0, "TE-042"); // old 3/6
    // Chanchal 3 ATK + Tamiraan 3 ATK = 6, exactly lethal to Nishor.
    const out = playCards(s, "GUARDIAN", [
      { cardId: "TE-022", lane: 0 },
      { cardId: "TE-020", lane: 0 },
    ]);
    expect(alive(out.state, nishor)).toBe(false);
    expect(nishor.flags["reactionUsed"]).toBeUndefined();
    expect(
      eventsOfType(out.events, "ABILITY_TRIGGERED").filter(
        (e) => e.data?.ability === "Second Act",
      ),
    ).toHaveLength(0);
  });

  it("does not retrigger Nishor's reaction on a later turn after it was consumed", () => {
    let s = neutral();
    const nishor = addUnit(s, "SHADOW", 0, "TE-042"); // old 3/6
    const allEvents: GameEvent[] = [];

    let out = playCards(s, "GUARDIAN", [{ cardId: "TE-022", lane: 0 }]); // 3 damage: 6 -> 3, survives, reacts
    allEvents.push(...out.events);
    expect(u(out.state, nishor).hp).toBe(3);
    expect(u(out.state, nishor).flags["reactionUsed"]).toBe(true);

    s = resolveTurn(out.state).state; // end turn 1, begin turn 2
    expect(s.phase).toBe("PLAN");
    out = playCards(s, "GUARDIAN", [{ cardId: "TE-022", lane: 0 }]); // 3 more: 3 -> 0, dies
    allEvents.push(...out.events);
    expect(alive(out.state, nishor)).toBe(false);

    const triggers = allEvents.filter(
      (e) => e.type === "ABILITY_TRIGGERED" && e.data?.ability === "Second Act",
    );
    expect(triggers).toHaveLength(1);
  });
});

/* ================================================================== */
/* Full turn-6 combat resolution                                       */
/* ================================================================== */

describe("Combat V2 turn-6 resolution", () => {
  it("resolves combat before end-of-turn effects and final scoring, flipping lane 2 on turn 6", () => {
    // Locations have no combat-stage or final bonuses; TE-L01's end-of-turn
    // heal only sees full-HP units here.
    const s = revealed(["TE-L01", "TE-L03", "TE-L04"], { initiative: "GUARDIAN" });
    s.turn = 6;

    const shadowLane0 = addUnit(s, "SHADOW", 0, "TE-048"); // 1/1
    const guardianLane1 = addUnit(s, "GUARDIAN", 1, "TE-043"); // 2/4
    const shadowLane1 = addUnit(s, "SHADOW", 1, "TE-049"); // 2/6
    addUnit(s, "GUARDIAN", 2, "TE-048"); // 1/1

    // Ayman (1 ATK / 2 HP, entry draw 1) joins lane 2 on turn 6.
    // Pre-combat lane 2: Guardian 4 + 2 = 6 HP vs Shadow 6 HP -> neutral.
    const pre = commitBoth(s, [{ cardId: "TE-027", lane: 1 }], [], {
      stopAfter: "entries",
    });
    expect(pre.state.combatResolved).toBe(false);
    let scores = getLaneScores(pre.state);
    expect(scores.GUARDIAN[1]).toBe(6);
    expect(scores.SHADOW[1]).toBe(6);
    // Without combat: Shadow claims lane 1, Guardian claims lane 3 -> 1-1 draw.
    expect(resolveFinalScores(pre.state).claimed).toEqual({ GUARDIAN: 1, SHADOW: 1 });

    const combat = resolveCombatStep(pre.state);
    expect(combat.state.combatResolved).toBe(true);
    const pools = attackPools(combat.events);
    expect(pools).toHaveLength(1);
    expect(pools[0]!.actor).toBe("GUARDIAN");
    expect(pools[0]!.data?.lane).toBe(1);
    expect(pools[0]!.data?.amount).toBe(1);
    expect(u(combat.state, shadowLane1).hp).toBe(5);
    expect(u(combat.state, guardianLane1).hp).toBe(4);
    expect(alive(combat.state, shadowLane0)).toBe(true);
    scores = getLaneScores(combat.state);
    expect(scores.GUARDIAN[1]).toBe(6);
    expect(scores.SHADOW[1]).toBe(5);

    // Combat resolves before end-of-turn effects and the final score/result.
    const ended = resolveTurn(combat.state);
    const allEvents = [...pre.events, ...combat.events, ...ended.events];
    expect(ended.state.phase).toBe("FINISHED");
    expect(ended.state.result?.winner).toBe("GUARDIAN");
    expect(ended.state.result?.claimed).toEqual({ GUARDIAN: 2, SHADOW: 1 });
    expect(ended.state.result?.lanes[0].claimedBy).toBe("SHADOW");
    expect(ended.state.result?.lanes[1].claimedBy).toBe("GUARDIAN");
    expect(ended.state.result?.lanes[1].guardianBaseScore).toBe(6);
    expect(ended.state.result?.lanes[1].shadowBaseScore).toBe(5);
    expect(ended.state.result?.lanes[2].claimedBy).toBe("GUARDIAN");

    const lastPoolIndex = allEvents.map((e) => e.type === "ATTACK_POOL").lastIndexOf(true);
    const turnEndedIndex = allEvents.findIndex((e) => e.type === "TURN_ENDED");
    const finishedIndex = allEvents.findIndex(
      (e) => e.type === "MATCH_FINISHED" && e.data?.reason === "LANES",
    );
    expect(lastPoolIndex).toBeGreaterThanOrEqual(0);
    expect(lastPoolIndex).toBeLessThan(turnEndedIndex);
    expect(turnEndedIndex).toBeLessThan(finishedIndex);
    expect(ended.state.turn).toBe(6);
    expect(ended.state.players.GUARDIAN.pending).toHaveLength(0);
    expect(ended.state.pendingEntries).toHaveLength(0);
  });
});
