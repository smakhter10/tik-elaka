import { describe, expect, it } from "vitest";
import { withExperiments } from "../../scripts/v3BalanceExperiments";
import { CHARACTER_ARTWORK } from "../../src/data/artwork";
import { V3_CHARACTERS, V3_STARTER_DECKS, getV3CardDefinition } from "../../src/data/combatV3";
import { applyCommand, resolveNext } from "../../src/engine/gameEngine";
import { createMatch } from "../../src/engine/gameState";
import { findUnit, otherSide, unitsInLane } from "../../src/engine/helpers";
import { getLaneScores } from "../../src/engine/scoring";
import { V3_ABILITIES } from "../../src/engine/v3Abilities";
import { V3Resolution, type V3AbilityRegistry } from "../../src/engine/v3Combat";
import { newV3CombatState } from "../../src/engine/v3Rules";
import type { CardInstance, Command, GameEvent, LaneIndex, MatchState, Side } from "../../src/engine/types";
import { addUnit, commitBoth, forceEndTurn, passTurn, setHand } from "../helpers";
import { validatePlan } from "../../src/engine/validator";
import { expireV3Turn } from "../../src/engine/v3Actions";

const G = "GUARDIAN";
const S = "SHADOW";
const registry: V3AbilityRegistry = V3_ABILITIES;
const covered: string[] = [];

function match(location = "TE-L11", initiative: Side = G, turn = 4, seed = 19) {
  const state = applyCommand(createMatch({
    rules: "V3", guardianDeck: [...V3_STARTER_DECKS[G]], shadowDeck: [...V3_STARTER_DECKS[S]],
    initialInitiative: initiative, locationIds: [location, "TE-L02", "TE-L17"], revealOrder: [0, 1, 2],
  }, seed), { type: "START_MATCH" }).state;
  state.turn = turn;
  return state;
}

function echo(
  state: MatchState, side: Side, lane: LaneIndex, identity = "TE-027", overrides: Partial<CardInstance> = {},
) {
  const def = getV3CardDefinition(identity, side)!;
  return addUnit(state, side, lane, identity, {
    variantId: def.id, attack: def.attack, hp: def.hp, maxHp: def.hp, combat: newV3CombatState(), ...overrides,
  });
}

function scene(id: string, side: Side) {
  const state = match();
  const opponent = otherSide(side);
  const events: GameEvent[] = [];
  const ctx = new V3Resolution(state, events, registry);
  const source = echo(state, side, 1, id, { deploymentTurn: state.turn });
  source.hp -= source.hp > 1 ? 1 : 0;
  const oldest = echo(state, side, 1, "TE-027", { hp: 3, maxHp: 6 });
  const weakest = echo(state, side, 1, "TE-044", { hp: 1, maxHp: 2 });
  ctx.modifyAttack(weakest.instanceId, 2 - weakest.attack);
  const small = echo(state, opponent, 1, "TE-032", { hp: 2, maxHp: 2, deploymentTurn: state.turn });
  const large = echo(state, opponent, 1, "TE-037", { hp: 9, maxHp: 9, deploymentTurn: state.turn });
  ctx.modifyAttack(large.instanceId, 5);
  const left = echo(state, side, 0, "TE-027", { hp: 1, maxHp: 4 });
  const right = echo(state, side, 2, "TE-027", { hp: 2, maxHp: 4 });
  const leftEnemy = echo(state, opponent, 0, "TE-027", { hp: 3, maxHp: 3 });
  const rightEnemy = echo(state, opponent, 2, "TE-027", { hp: 4, maxHp: 4 });
  events.length = 0;
  return { state, events, ctx, source, oldest, weakest, small, large, left, right, leftEnemy, rightEnemy };
}

type Scene = ReturnType<typeof scene>;
type Trial = [string, Side, (s: Scene) => void];
const ward = (unit: CardInstance) => unit.combat?.ward?.amount;
const shielded = (unit: CardInstance) => unit.combat?.fullShield;

function attackAtCombat(s: Scene, amount: number) {
  s.ctx.basicCombat();
  const pool = s.events.find((event) => event.type === "ATTACK_POOL" &&
    (event.data?.attackerIds as string[]).includes(s.source.instanceId));
  expect(pool?.data?.effectiveAttacks).toContain(amount);
}

describe("V3.1 targeted balance trials", () => {
  it.each([["A", "TE-002", 6, 2], ["C", "TE-044", 5, 5]] as const)(
    "%s affords the heavy card on turn five and in a legal turn-six combination", (experiment, id, attack, hp) =>
      withExperiments([experiment], () => {
        const state = match("TE-L15", S, 5);
        const printed = getV3CardDefinition(id, S)!;
        expect(printed).toMatchObject({ energy: 5, attack, hp });
        const one = V3_CHARACTERS.find((card) => card.faction === S && card.energy === 1)!;
        const [heavy, cheap] = setHand(state, S, [id, one.identityId]);
        const plays = [{ cardInstanceId: heavy!.instanceId, lane: 0 }, { cardInstanceId: cheap!.instanceId, lane: 1 }] as const;
        state.players[S].energy = 5;
        expect(validatePlan(state, S, plays.slice(0, 1)).ok).toBe(true);
        expect(validatePlan(state, S, [...plays]).ok).toBe(false);
        state.turn = 6;
        state.players[S].energy = 6;
        expect(validatePlan(state, S, [...plays]).ok).toBe(true);
        const result = commitBoth(state, [], [{ cardId: id, lane: 0 }], { stopAfter: "placements" });
        expect(unitsInLane(result.state.lanes[0], S)[0]).toMatchObject({ attack: attack + 2, hp });
      }),
  );

  it("preserves Chhayaraj's grouped damage and Attack through personal Ward and Full Shield", () =>
    withExperiments(["A"], () => {
      const s = scene("TE-002", S);
      s.ctx.ward(s.small.instanceId, 1);
      s.ctx.shield(s.large.instanceId);
      s.ctx.runAbility("ON_DEPLOY", s.source);
      const hits = s.events.filter((event) => event.type === "DAMAGE_RESOLVED");
      expect(hits.map((event) => event.v3?.damage?.prevented)).toEqual([1, 1]);
      expect(new Set(hits.map((event) => event.v3?.batchId)).size).toBe(1);
      expect(s.source.attack).toBe(6);
    }));

  it("caps Shakib's own conditional contribution at seven before other modifiers", () =>
    withExperiments(["C"], () => attackAtCombat(scene("TE-044", S), 7)));

  it("allows sequential heavy deployments under both cost trials within the normal two-turn budget", () =>
    withExperiments(["A", "C"], () => {
      const state = match("TE-L07", S, 5);
      const [shakib, leader, support] = setHand(state, S, ["TE-044", "TE-002", "TE-027"]);
      const playShakib = { cardInstanceId: shakib!.instanceId, lane: 0 } as const;
      const playLeader = { cardInstanceId: leader!.instanceId, lane: 1 } as const;
      const playSupport = { cardInstanceId: support!.instanceId, lane: 2 } as const;
      state.players[S].energy = 5;
      expect(validatePlan(state, S, [playShakib]).ok).toBe(true);
      state.turn = 6;
      state.players[S].energy = 6;
      expect(validatePlan(state, S, [playShakib, playLeader]).ok).toBe(false);
      expect(validatePlan(state, S, [playLeader, playSupport]).ok).toBe(true);
    }));

  it.each([["A", "TE-002"], ["C", "TE-044"]] as const)("uses the new printed cost to count distinct Energy at Golap Durbar for %s", (id, heavy) => {
    const royalAssembly = () => {
      const state = match("TE-L07", G, 6);
      for (const unit of ["TE-027", "TE-037", heavy]) echo(state, S, 0, unit);
      return forceEndTurn(state).events.some((event) => event.type === "LOCATION_TRIGGERED" && event.data?.location === "TE-L07");
    };
    expect(withExperiments([], royalAssembly)).toBe(true);
    expect(withExperiments([id], royalAssembly)).toBe(false);
  });

  it("only prevents a point of damage when the reduced pool would have dealt it", () => {
    const play = (experiment: boolean, defenderHp: number) => withExperiments(experiment ? ["B"] : [], () => {
      const state = match("TE-L07", S);
      const events: GameEvent[] = [];
      const ctx = new V3Resolution(state, events, registry);
      const older = echo(state, G, 1, "TE-044", { deploymentTurn: state.turn - 1 });
      older.combat!.reactivatedThisTurn = true;
      const muneira = echo(state, S, 1, "TE-028", { deploymentTurn: state.turn, hp: defenderHp });
      ctx.runAbility("ON_DEPLOY", muneira);
      ctx.basicCombat();
      const pool = events.find((event) => event.type === "ATTACK_POOL" && event.actor === G)!;
      return { attack: pool.data?.amount, damage: pool.v3?.damage?.actualHpLost };
    });
    expect(play(false, 6)).toEqual({ attack: 6, damage: 6 });
    expect(play(true, 6)).toEqual({ attack: 5, damage: 5 });
    expect(play(false, 4)).toEqual({ attack: 6, damage: 4 });
    expect(play(true, 4)).toEqual({ attack: 5, damage: 4 });
  });

  it("uses audited entry eligibility for legacy Muneira", () => {
    const s = scene("TE-028", S);
    s.large.deploymentTurn = s.state.turn - 1;
    s.large.combat!.reactivatedThisTurn = true;
    s.ctx.runAbility("ON_DEPLOY", s.source);
    expect(s.large.attack).toBe(6);
    expect(s.small.attack).toBe(2);
  });

  it("uses a shared combat snapshot and oldest tie-break when suppressing moved or reactivated attackers", () =>
    withExperiments(["B"], () => {
      for (const reactivated of [false, true]) {
        const state = match();
        const events: GameEvent[] = [];
        const ctx = new V3Resolution(state, events, registry);
        const first = echo(state, G, 0, "TE-054", { deploymentTurn: state.turn });
        const second = echo(state, G, 1, "TE-044", { deploymentTurn: state.turn });
        ctx.modifyAttack(first.instanceId, 4 - first.attack);
        ctx.modifyAttack(second.instanceId, 4 - second.attack);
        echo(state, G, 1, "TE-027", { attack: 9, deploymentTurn: state.turn - 1 });
        const muneira = echo(state, S, 1, "TE-028", { deploymentTurn: state.turn });
        expect(ctx.move(first.instanceId, "LOWER_ADJACENT_SCORE")).toBe(true);
        expect(first.lane).toBe(1);
        if (reactivated) {
          first.deploymentTurn--;
          first.combat!.reactivatedThisTurn = true;
        }
        ctx.basicCombat();
        const suppression = events.find((event) => event.type === "POWER_CHANGED" && event.sourceId === muneira.instanceId);
        expect(suppression).toMatchObject({ targetIds: [first.instanceId], before: 4, after: 3 });
        expect(events.find((event) => event.type === "ABILITY_TRIGGERED" && event.sourceId === muneira.instanceId)?.data?.trigger)
          .toBe("COMBAT");
      }
    }));

  it("ignores tokens, inactive units and Muneira's later reactivation", () =>
    withExperiments(["B"], () => {
      for (const olderSource of [false, true]) {
        const state = match();
        const events: GameEvent[] = [];
        const ctx = new V3Resolution(state, events, registry);
        const inactive = echo(state, G, 1, "TE-027", { deploymentTurn: state.turn - 1 });
        ctx.summon(inactive.instanceId, 1);
        if (olderSource) echo(state, G, 1, "TE-044", { deploymentTurn: state.turn });
        const source = echo(state, S, 1, "TE-028", { deploymentTurn: state.turn - Number(olderSource) });
        source.combat!.reactivatedThisTurn = olderSource;
        ctx.basicCombat();
        expect(events.some((event) => event.type === "ABILITY_TRIGGERED" && event.sourceId === source.instanceId)).toBe(false);
      }
    }));

  it("uses actual healing before applying Tahsaan’s oldest-other-ally Ward fallback", () =>
    withExperiments(["D"], () => {
      const injured = scene("TE-017", G);
      injured.ctx.runAbility("ON_DEPLOY", injured.source);
      expect([injured.oldest.hp, injured.weakest.hp, injured.source.maxHp]).toEqual([4, 2, 4]);
      expect(ward(injured.oldest)).toBeUndefined();

      for (const existing of [0, 2]) {
        const s = scene("TE-017", G);
        for (const ally of [s.oldest, s.weakest]) ally.hp = ally.maxHp;
        if (existing) s.ctx.ward(s.oldest.instanceId, existing);
        s.ctx.runAbility("ON_DEPLOY", s.source);
        expect([ward(s.oldest), ward(s.weakest), ward(s.source)]).toEqual([existing || 1, undefined, undefined]);
        expireV3Turn(s.state, s.events);
        expect(ward(s.oldest)).toBe(existing || 1);
      }

      const state = match();
      const events: GameEvent[] = [];
      const source = echo(state, G, 1, "TE-017", { deploymentTurn: state.turn });
      new V3Resolution(state, events, registry).runAbility("ON_DEPLOY", source);
      expect(ward(source)).toBeUndefined();
    }));
});

function cases(category: string, trials: Trial[]) {
  for (const [id, side] of trials) covered.push(getV3CardDefinition(id, side)!.ability.id);
  describe(category, () => {
    it.each(trials)("%s %s resolves its catalog ability", (id, side, verify) => {
      const s = scene(id, side);
      if (getV3CardDefinition(id, side)!.ability.timings.includes("ON_DEPLOY")) s.ctx.runAbility("ON_DEPLOY", s.source);
      verify(s);
      expect(s.events.some((event) => event.type === "ABILITY_TRIGGERED" &&
        event.sourceId === s.source.instanceId && event.v3?.abilityId === getV3CardDefinition(id, side)!.ability.id)).toBe(true);
    });
  });
}

cases("C1 Mythological leaders", [
  ["TE-001", G, (s) => {
    expect([s.source.hp, s.oldest.hp, s.weakest.hp, s.left.hp]).toEqual([2, 4, 2, 1]);
    expect([s.source, s.oldest, s.weakest].map(shielded)).toEqual([true, true, true]);
    expect(shielded(s.left)).toBeUndefined();
    const late = s.ctx.summon(s.source.instanceId, 1)!;
    expect(shielded(late)).toBeUndefined();
  }],
  ["TE-002", S, (s) => {
    expect([s.small.hp, s.large.hp, s.leftEnemy.hp, s.source.attack]).toEqual([1, 8, 3, 6]);
    const hits = s.events.filter(({ type }) => type === "HP_CHANGED");
    expect(new Set(hits.map(({ v3 }) => v3?.batchId)).size).toBe(1);
    expect(hits.map(({ targetIds }) => targetIds?.[0])).toEqual([s.small.instanceId, s.large.instanceId]);
  }],
]);

cases("C2 Historical legends", [
  ["TE-005", G, (s) => expect([ward(s.oldest), ward(s.weakest), ward(s.source)]).toEqual([1, undefined, undefined])],
  ["TE-005", S, (s) => expect([ward(s.oldest), ward(s.weakest), ward(s.source)]).toEqual([undefined, 2, undefined])],
  ["TE-006", G, (s) => attackAtCombat(s, 6)],
  ["TE-006", S, (s) => attackAtCombat(s, 6)],
  ["TE-004", G, (s) => expect([s.small.hp, s.large.hp]).toEqual([2, 7])],
  ["TE-004", S, (s) => expect([s.small.hp, s.large.hp]).toEqual([0, 9])],
  ["TE-009", G, (s) => expect([s.oldest.hp, s.weakest.hp, s.source.hp]).toEqual([5, 1, 2])],
  ["TE-009", S, (s) => expect([s.large.hp, s.oldest.hp, s.weakest.hp]).toEqual([8, 4, 1])],
]);

cases("C3 Football", [
  ["TE-037", G, (s) => expect([ward(s.source), ward(s.oldest), ward(s.weakest)]).toEqual([2, 2, undefined])],
  ["TE-037", S, (s) => expect([ward(s.source), s.large.attack, s.small.attack]).toEqual([2, 4, 3])],
  ["TE-038", G, (s) => expect([s.oldest.hp, s.oldest.lane, s.weakest.lane]).toEqual([5, 0, 1])],
  ["TE-038", S, (s) => expect([s.oldest.hp, s.oldest.lane, s.weakest.hp]).toEqual([5, 1, 1])],
  ["TE-021", G, (s) => attackAtCombat(s, 5)],
  ["TE-021", S, (s) => attackAtCombat(s, 5)],
  ["TE-039", G, (s) => expect([s.source.lane, s.source.attack]).toEqual([0, 3])],
  ["TE-039", S, (s) => {
    echo(s.state, G, 1, "TE-027");
    echo(s.state, G, 1, "TE-027");
    attackAtCombat(s, 4);
  }],
]);

cases("C4 Cricket", [
  ["TE-018", G, (s) => expect([s.large.hp, s.oldest.hp, s.weakest.hp]).toEqual([8, 5, 1])],
  ["TE-018", S, (s) => expect([s.large.hp, s.oldest.hp, s.weakest.hp]).toEqual([7, 5, 1])],
  ["TE-020", G, (s) => {
    s.ctx.direct(s.oldest.instanceId, 3);
    s.ctx.direct(s.weakest.instanceId, 1);
    attackAtCombat(s, 5);
  }],
  ["TE-020", S, (s) => { s.ctx.direct(s.small.instanceId, 2); attackAtCombat(s, 5); }],
  ["TE-040", G, (s) => attackAtCombat(s, 6)],
  ["TE-040", S, (s) => expect([s.small.hp, s.large.hp]).toEqual([1, 9])],
  ["TE-041", G, (s) => expect([ward(s.source), ward(s.oldest), ward(s.weakest)]).toEqual([1, undefined, 1])],
  ["TE-041", S, (s) => expect([ward(s.source), s.large.attack, s.small.attack]).toEqual([1, 4, 3])],
]);

cases("C5 Film and television", [
  ["TE-022", G, (s) => {
    expect(s.source.attack).toBe(5);
    expect(s.events.find(({ type }) => type === "POWER_CHANGED")?.v3?.copiedFromId).toBe(s.weakest.instanceId);
  }],
  ["TE-022", S, (s) => {
    expect(s.source.attack).toBe(5);
    expect(s.events.find(({ type }) => type === "POWER_CHANGED")?.v3?.copiedFromId).toBe(s.large.instanceId);
  }],
  ["TE-024", G, (s) => expect([ward(s.oldest), ward(s.weakest), ward(s.source)]).toEqual([2, undefined, undefined])],
  ["TE-024", S, (s) => expect([s.large.attack, s.small.attack]).toEqual([4, 3])],
  ["TE-042", G, (s) => {
    s.ctx.direct(s.source.instanceId, 1);
    expect([s.small.hp, s.large.hp]).toEqual([0, 9]);
  }],
  ["TE-042", S, (s) => {
    s.ctx.direct(s.source.instanceId, 1);
    expect([s.small.hp, s.large.hp]).toEqual([0, 8]);
  }],
  ["TE-043", G, (s) => expect([s.left.hp, s.right.hp, s.oldest.hp]).toEqual([3, 4, 3])],
  ["TE-043", S, (s) => {
    expect([s.leftEnemy.hp, s.left.hp, s.rightEnemy.hp, s.right.hp, s.oldest.hp]).toEqual([2, 2, 3, 3, 3]);
    expect(s.events.filter(({ type, data }) => type === "HP_CHANGED" && data?.reason === "damage")
      .map(({ targetIds }) => targetIds?.[0])).toEqual([s.leftEnemy.instanceId, s.rightEnemy.instanceId]);
  }],
  ["TE-044", G, (s) => attackAtCombat(s, 7)],
  ["TE-044", S, (s) => attackAtCombat(s, 7)],
  ["TE-045", G, (s) => expect([ward(s.weakest), ward(s.oldest)]).toEqual([2, undefined])],
  ["TE-045", S, (s) => expect([s.weakest.hp, s.weakest.maxHp, ward(s.weakest), ward(s.oldest)]).toEqual([2, 3, 1, undefined])],
  ["TE-046", G, (s) => expect(s.state.players[G].hand).toHaveLength(5)],
  ["TE-046", S, (s) => expect(s.state.players[S].hand).toHaveLength(5)],
  ["TE-047", G, (s) => tishaCap(s, (e) => e.data?.reason === "max-hp", 6)],
  ["TE-047", S, (s) => tishaCap(s, (e) => e.type === "DAMAGE_RESOLVED", 3)],
  ["TE-048", G, (s) => expectEcho(s, "Blank Echo")],
  ["TE-048", S, (s) => expectEcho(s, "Shadow Echo")],
]);

function tishaCap(s: Scene, isEffect: (event: GameEvent) => boolean, maxHp: number) {
  for (let i = 0; i < 3; i++) s.ctx.runAbility("END_OF_TURN", s.source);
  expect(s.events.filter(isEffect)).toHaveLength(2);
  expect(s.source.combat?.abilityUses[getV3CardDefinition(s.source.definitionId!, s.source.owner)!.ability.id]).toBe(2);
  expect(s.source.maxHp).toBe(maxHp);
}

function expectEcho(s: Scene, label: string) {
  const token = unitsInLane(s.state.lanes[1], s.source.owner).find(({ origin }) => origin === "SUMMON");
  expect(token).toMatchObject({ attack: 0, hp: 1, maxHp: 1, definitionId: null });
  expect(s.events.find(({ type }) => type === "TOKEN_SUMMONED")?.message).toContain(label);
  expect(s.ctx.reactivate(s.source.instanceId, token!.instanceId)).toBe(false);
  expect(getLaneScores(s.state)[s.source.owner][1]).toBe(s.source.hp + s.oldest.hp + s.weakest.hp + 1);
}

cases("C6 Public life", [
  ["TE-049", G, (s) => expect([s.left.hp, s.right.hp, s.oldest.hp]).toEqual([3, 4, 3])],
  ["TE-049", S, (s) => expect([s.left.hp, s.right.hp, s.oldest.hp]).toEqual([3, 4, 5])],
  ["TE-050", G, (s) => expect([s.oldest.combat?.reactivatedThisTurn, s.weakest.combat?.reactivatedThisTurn]).toEqual([true, false])],
  ["TE-050", S, (s) => { expect(s.small.hp).toBe(1); attackAtCombat(s, 4); }],
  ["TE-051", G, (s) => expect([s.weakest.hp, s.weakest.maxHp, s.oldest.maxHp]).toEqual([2, 3, 6])],
  ["TE-051", S, (s) => expect([ward(s.weakest), ward(s.source)]).toEqual([2, undefined])],
]);

cases("C7 Music and dance", [
  ["TE-017", G, (s) => expect([s.oldest.hp, s.weakest.hp, s.source.hp, s.left.hp]).toEqual([4, 2, 3, 1])],
  ["TE-017", S, (s) => {
    expect([s.oldest.attack, s.oldest.combat?.reactivatedThisTurn, s.weakest.combat?.reactivatedThisTurn]).toEqual([3, true, false]);
    s.ctx.basicCombat();
    const pool = s.events.find(({ type, actor }) => type === "ATTACK_POOL" && actor === S);
    expect(pool?.data).toMatchObject({ amount: 5, attackerIds: [s.source.instanceId, s.oldest.instanceId] });
  }],
  ["TE-052", G, (s) => attackAtCombat(s, 5)],
  ["TE-052", S, (s) => {
    s.ctx.direct(s.weakest.instanceId, 1);
    echo(s.state, G, 1);
    attackAtCombat(s, 5);
  }],
  ["TE-053", G, (s) => expect([ward(s.source), ward(s.weakest), ward(s.oldest)]).toEqual([1, 2, undefined])],
  ["TE-053", S, (s) => {
    const older = echo(s.state, G, 1, "TE-032");
    const inactive = echo(s.state, G, 1, "TE-029");
    expect(s.ctx.reactivate(s.small.instanceId, older.instanceId)).toBe(true);
    s.ctx.basicCombat();
    expect([s.small.attack, s.large.attack, older.attack, inactive.attack]).toEqual([2, 5, 2, 2]);
    expect(s.events.filter(({ type, sourceId }) => type === "POWER_CHANGED" && sourceId === s.source.instanceId))
      .toHaveLength(3);
  }],
  ["TE-054", G, (s) => expect([s.source.lane, s.source.attack]).toEqual([0, 2])],
  ["TE-054", S, (s) => expect([s.source.lane, s.left.hp, s.oldest.hp]).toEqual([0, 3, 3])],
]);

cases("C8 Digital creators", [
  ["TE-031", G, (s) => expect([s.oldest.hp, s.oldest.maxHp, s.weakest.hp]).toEqual([6, 7, 1])],
  ["TE-031", S, (s) => expect([s.small.hp, s.oldest.hp, s.weakest.hp]).toEqual([1, 5, 1])],
  ["TE-029", G, (s) => expect([s.source.lane, s.source.hp, s.source.maxHp]).toEqual([0, 4, 5])],
  ["TE-029", S, (s) => expect([s.source.lane, s.source.hp, s.source.maxHp]).toEqual([0, 2, 3])],
  ["TE-027", G, (s) => expect(s.state.players[G].hand).toHaveLength(5)],
  ["TE-027", S, (s) => {
    expect(s.state.players[S].hand).toHaveLength(4);
    s.ctx.direct(s.oldest.instanceId, 3);
    s.ctx.direct(s.weakest.instanceId, 1);
    s.ctx.runAbility("ON_DEPLOY", s.source);
    expect(s.state.players[S].hand).toHaveLength(5);
  }],
  ["TE-028", G, (s) => expect([ward(s.oldest), ward(s.source)]).toEqual([2, undefined])],
  ["TE-028", S, (s) => expect([s.large.attack, s.small.attack]).toEqual([5, 3])],
  ["TE-032", G, (s) => expect([s.large.attack, s.small.attack]).toEqual([5, 4])],
  ["TE-032", S, (s) => expect([s.small.hp, s.large.hp]).toEqual([1, 9])],
  ["TE-033", G, (s) => expect([s.weakest.hp, s.weakest.maxHp, s.oldest.hp]).toEqual([2, 3, 3])],
  ["TE-033", S, (s) => attackAtCombat(s, 4)],
]);

describe("V3 ability registry", () => {
  it("has one tested registration for each printed definition and exactly its published timings", () => {
    const ids = V3_CHARACTERS.map(({ ability }) => ability.id).sort();
    expect(new Set(ids).size).toBe(70);
    expect(Object.keys(registry).sort()).toEqual(ids);
    expect([...covered].sort()).toEqual(ids);
    for (const def of V3_CHARACTERS) {
      const registration = registry[def.ability.id]!;
      expect(Object.keys(registration).sort()).toEqual([...def.ability.timings].sort());
      expect(Object.values(registration).every((handler) => typeof handler === "function")).toBe(true);
      expect(getV3CardDefinition(def.identityId, def.faction)).toBe(def);
      expect(def.artworkUrl).toBe(CHARACTER_ARTWORK[def.faction][def.identityId]);
    }
  });

  it.each(V3_CHARACTERS)("$id can resolve a legal deployment with no other targets", (def) => {
    const state = match();
    const play = [{ cardId: def.identityId, lane: 1 as const }];
    const result = commitBoth(state, def.faction === G ? play : [], def.faction === S ? play : []);
    const unit = result.state.lanes.flatMap((lane) => unitsInLane(lane, def.faction))
      .find((candidate) => candidate.variantId === def.id);
    const soloReinforcement = def.id === "TE-029:guardian" ? 1 : 0;
    expect(unit).toMatchObject({ maxHp: def.hp + soloReinforcement, owner: def.faction });
    expect(result.events.filter(({ type }) => type === "CARD_DEPLOYED")).toHaveLength(1);
    expect(result.events.filter(({ type }) => type === "ABILITY_TRIGGERED")
      .every(({ v3 }) => v3?.abilityId === def.ability.id)).toBe(true);
    const basic = result.events.find(({ type }) => type === "ATTACK_POOL");
    expect(basic?.data?.attackerIds).toEqual([unit?.instanceId]);
  });
});

describe("V3 registered ability interactions", () => {
  it.each([G, S] as const)("leader entry order follows %s initiative while the basic pools share a batch", (initiative) => {
    const state = match("TE-L11", initiative, 6);
    const fragile = echo(state, G, 0, "TE-027", { hp: 1 });
    const result = commitBoth(state, [{ cardId: "TE-001", lane: 0 }], [{ cardId: "TE-002", lane: 0 }]);
    const entries = result.events.filter(({ type }) => type === "ABILITY_TRIGGERED");
    expect(entries.map(({ actor }) => actor)).toEqual([initiative, otherSide(initiative)]);
    expect(findUnit(result.state, fragile.instanceId)).toBeNull();
    const pools = result.events.filter(({ type }) => type === "ATTACK_POOL");
    expect(pools.map(({ data }) => data?.amount)).toEqual([0, 6]);
    expect(new Set(pools.map(({ v3 }) => v3?.batchId)).size).toBe(1);
    const blocks = result.events.filter(({ v3 }) => v3?.prevention === "FULL_SHIELD");
    expect(blocks.length).toBeGreaterThan(0);
    expect(blocks.every(({ data }) => data?.basic === (initiative === S))).toBe(true);
    expect(blocks.some(({ targetIds }) => targetIds?.includes(fragile.instanceId))).toBe(initiative === G);
  });

  it("applies Chhayaraj's grouped damage through Lal Durg and character Ward in order", () => {
    const state = match("TE-L08");
    const first = echo(state, G, 0);
    const second = echo(state, G, 0);
    const third = echo(state, G, 0);
    const events: GameEvent[] = [];
    const ctx = new V3Resolution(state, events, registry);
    ctx.ward(first.instanceId, 2);
    ctx.ward(second.instanceId, 2);
    const leader = echo(state, S, 0, "TE-002", { deploymentTurn: state.turn });
    ctx.runAbility("ON_DEPLOY", leader);
    expect([first.hp, second.hp, third.hp, ward(first), ward(second)]).toEqual([2, 2, 1, 2, undefined]);
    expect(events.filter(({ type }) => type === "DAMAGE_PREVENTED").map(({ v3 }) => v3?.prevention))
      .toEqual(["LOCATION_WARD", "CHARACTER_WARD"]);
  });

  it("breaks only the ally's shield that blocks Jolbon's end-turn hit", () => {
    const state = match("TE-L14");
    echo(state, G, 0, "TE-037", { hp: 6 });
    const played = commitBoth(state, [{ cardId: "TE-001", lane: 0 }], []);
    const result = resolveNext(played.state);
    const prevention = result.events.findIndex((e) => e.type === "DAMAGE_PREVENTED" && e.v3?.prevention === "FULL_SHIELD");
    const broken = result.events.findIndex((e) => e.type === "SHIELD_CHANGED" && e.data?.action === "consumed");
    expect(prevention).toBeGreaterThanOrEqual(0);
    expect(broken).toBeGreaterThan(prevention);
    expect(unitsInLane(result.state.lanes[0], G).map(({ hp }) => hp)).toEqual([7, 2]);
    expect(unitsInLane(result.state.lanes[0], G).map(shielded)).toEqual([undefined, true]);
  });

  it("allows one Tahsaan activation for the only available ally and carries it through a location move", () => {
    const state = match("TE-L03", S);
    const ally = echo(state, S, 1, "TE-032", { hp: 1, maxHp: 4 });
    const events: GameEvent[] = [];
    const ctx = new V3Resolution(state, events, registry);
    ctx.ward(ally.instanceId, 2);
    ctx.shield(ally.instanceId);
    const result = commitBoth(state, [], [{ cardId: "TE-017", lane: 1 }], { stopAfter: "entries" });
    const activated = findUnit(result.state, ally.instanceId)!.unit;
    const tahsaan = unitsInLane(result.state.lanes[1], S).find((unit) => unit.definitionId === "TE-017")!;
    const next = new V3Resolution(result.state, events, registry);
    expect(next.reactivate(tahsaan.instanceId, activated.instanceId, 1)).toBe(false);
    expect(next.move(activated.instanceId, "LOWER_ADJACENT_SCORE")).toBe(true);
    expect(activated).toMatchObject({ lane: 0, hp: 3, maxHp: 6, attack: 5 });
    expect([shielded(activated), ward(activated)]).toEqual([true, 2]);
    next.basicCombat();
    expect(events.find(({ type, data }) => type === "ATTACK_POOL" && data?.lane === 0)?.data)
      .toMatchObject({ amount: 5, attackerIds: [activated.instanceId] });
  });

  it("filters Nahid's targets using effective Attack, older hand deployments, and prior activation", () => {
    const state = match();
    const strong = echo(state, G, 0, "TE-032");
    const allowed = echo(state, G, 0, "TE-040");
    const events: GameEvent[] = [];
    const ctx = new V3Resolution(state, events, registry);
    ctx.modifyAttack(allowed.instanceId, -2);
    const result = commitBoth(state, [{ cardId: "TE-050", lane: 0 }], [], { stopAfter: "entries" });
    expect(result.events.filter(({ type }) => type === "REACTIVATED").map(({ targetIds }) => targetIds?.[0]))
      .toEqual([allowed.instanceId]);
    expect(findUnit(result.state, strong.instanceId)?.unit.combat?.reactivatedThisTurn).toBe(false);
  });

  it("blocks Nishor's reaction under Full Shield and consumes the reaction only on surviving HP loss", () => {
    const state = match();
    const events: GameEvent[] = [];
    const ctx = new V3Resolution(state, events, registry);
    const victim = echo(state, G, 1, "TE-042");
    const enemy = echo(state, S, 1, "TE-037");
    ctx.shield(victim.instanceId);
    ctx.direct(victim.instanceId, 1, enemy.instanceId);
    expect(enemy.hp).toBe(6);
    state.turn++;
    ctx.direct(victim.instanceId, 1, enemy.instanceId);
    ctx.direct(victim.instanceId, 1, enemy.instanceId);
    expect(enemy.hp).toBe(4);
    expect(events.filter(({ type }) => type === "ABILITY_TRIGGERED")).toHaveLength(1);
  });

  it("uses post-Ward loss for Life Drain and heals nothing at Bhashar Alok", () => {
    for (const [location, drained, restored] of [["TE-L11", 1, 1], ["TE-L09", 0, 0]] as const) {
      const state = match(location);
      const events: GameEvent[] = [];
      const ctx = new V3Resolution(state, events, registry);
      const source = echo(state, S, 0, "TE-018");
      const ally = echo(state, S, 0, "TE-027", { hp: 1, maxHp: 4 });
      const target = echo(state, G, 0, "TE-037");
      ctx.ward(target.instanceId, 1);
      ctx.runAbility("ON_DEPLOY", source);
      expect([target.hp, ally.hp]).toEqual([7 - drained, 1 + restored]);
      expect(ward(target)).toBe(location === "TE-L09" ? 1 : undefined);
    }
  });

  it("counts Shadow Tisha's positive hit at full HP and also if Nishor kills her before healing", () => {
    const state = match();
    const events: GameEvent[] = [];
    const ctx = new V3Resolution(state, events, registry);
    const tisha = echo(state, S, 0, "TE-047");
    const victim = echo(state, G, 0, "TE-037");
    const ability = getV3CardDefinition("TE-047", S)!.ability.id;
    ctx.ward(victim.instanceId, 1);
    ctx.runAbility("END_OF_TURN", tisha);
    expect(tisha.combat?.abilityUses[ability]).toBeUndefined();
    ctx.runAbility("END_OF_TURN", tisha);
    expect(tisha.combat?.abilityUses[ability]).toBe(1);
    expect(tisha.hp).toBe(tisha.maxHp);
    echo(state, G, 0, "TE-042");
    ctx.direct(tisha.instanceId, 1);
    ctx.runAbility("END_OF_TURN", tisha);
    expect(tisha.hp).toBe(0);
    expect(tisha.combat?.abilityUses[ability]).toBe(2);
    expect(events.some(({ data, sourceId }) => data?.reason === "heal" && sourceId === tisha.instanceId)).toBe(false);
  });

  it("skips Shakiraan's heal if Nishor kills him, but heals with no enemy", () => {
    for (const withEnemy of [true, false]) {
      const state = match();
      const ctx = new V3Resolution(state, [], registry);
      const shakiraan = echo(state, G, 0, "TE-018", { hp: 1 });
      const ally = echo(state, G, 0, "TE-037", { hp: 3 });
      if (withEnemy) echo(state, S, 0, "TE-042");
      ctx.runAbility("ON_DEPLOY", shakiraan);
      expect(ally.hp).toBe(withEnemy ? 1 : 5);
    }
  });

  it("uses Chanchal's printed floor and applies existing additive modifiers after the copied baseline", () => {
    const state = match();
    const events: GameEvent[] = [];
    const ctx = new V3Resolution(state, events, registry);
    const chanchal = echo(state, S, 0, "TE-022");
    const weak = echo(state, G, 0, "TE-027");
    ctx.modifyAttack(chanchal.instanceId, -1);
    ctx.runAbility("ON_DEPLOY", chanchal);
    expect(chanchal.attack).toBe(1);
    ctx.modifyAttack(weak.instanceId, 3);
    ctx.runAbility("ON_DEPLOY", chanchal);
    expect(chanchal.attack).toBe(3);
    expect(events.filter(({ data }) => data?.reason === "copy").map(({ data }) => data?.baseline)).toEqual([2, 4]);
  });

  it("heals in place when Shadow Ridy's selected destination is blocked by reservations", () => {
    const s = scene("TE-054", S);
    s.state.players[S].pending = Array.from({ length: 3 }, (_, i) => ({
      cardInstanceId: `reserved-${i}`, definitionId: "TE-027", owner: S, lane: 0,
    }));
    s.ctx.runAbility("ON_DEPLOY", s.source);
    expect([s.source.lane, s.oldest.hp, s.left.hp]).toEqual([1, 5, 1]);
  });

  it("heals Jamal's selected ally even when the lowest-score destination has no slot", () => {
    const s = scene("TE-038", G);
    s.state.players[G].pending = Array.from({ length: 3 }, (_, i) => ({
      cardInstanceId: `reserved-${i}`, definitionId: "TE-027", owner: G, lane: 0,
    }));
    s.ctx.runAbility("ON_DEPLOY", s.source);
    expect([s.oldest.hp, s.oldest.lane, s.weakest.hp]).toEqual([5, 1, 1]);
    expect(s.events.some(({ type }) => type === "CHARACTER_MOVED")).toBe(false);
  });

  it("chooses Shadow Nadir's destination by enemy score even when the friendly preference differs", () => {
    const state = match();
    const ctx = new V3Resolution(state, [], registry);
    const nadir = echo(state, S, 1, "TE-029");
    echo(state, S, 2, "TE-037");
    echo(state, G, 0, "TE-037");
    ctx.runAbility("ON_DEPLOY", nadir);
    expect(nadir.lane).toBe(2);
  });

  it("does not give Shadow Nahid the combat bonus when his entry leaves a single enemy", () => {
    const s = scene("TE-050", S);
    s.small.hp = 1;
    s.ctx.runAbility("ON_DEPLOY", s.source);
    expect(s.small.hp).toBe(0);
    attackAtCombat(s, 3);
  });

  it("skips Shadow Polash's summon when his enemy is present but his formation is full", () => {
    const s = scene("TE-048", S);
    echo(s.state, S, 1);
    s.ctx.runAbility("ON_DEPLOY", s.source);
    expect(unitsInLane(s.state.lanes[1], S)).toHaveLength(4);
    expect(s.events.some(({ type }) => type === "TOKEN_SUMMONED")).toBe(false);
  });

  it("resolves entry deaths before basic combat and keeps both sides of a mutually lethal pool", () => {
    const state = match("TE-L05", G);
    const result = commitBoth(state,
      [{ cardId: "TE-004", lane: 0 }, { cardId: "TE-021", lane: 1 }],
      [{ cardId: "TE-027", lane: 0 }, { cardId: "TE-032", lane: 1 }]);
    const casualties = result.events.filter(({ type }) => type === "CHARACTER_REMOVED");
    expect(casualties.map(({ data }) => [data?.lane, data?.cause]))
      .toEqual([[0, "damage"], [1, "basic-combat"], [1, "basic-combat"]]);
    expect(result.events.filter(({ type, data }) => type === "ATTACK_POOL" && data?.lane === 1)).toHaveLength(2);
  });

  it("resolves Tisha and revealed location effects before the turn-six result", () => {
    const state = match("TE-L09", G, 6);
    state.lanes[1].location.revealed = true;
    const tisha = echo(state, G, 1, "TE-047");
    echo(state, G, 1, "TE-027");
    echo(state, S, 1, "TE-037", { hp: 4 });
    const result = passTurn(state);
    const timeline = result.events.filter(({ type }) => ["ABILITY_TRIGGERED", "LOCATION_TRIGGERED", "MATCH_FINISHED"].includes(type));
    expect(timeline.map(({ type }) => type)).toEqual(["ABILITY_TRIGGERED", "LOCATION_TRIGGERED", "LOCATION_TRIGGERED", "MATCH_FINISHED"]);
    expect(findUnit(result.state, tisha.instanceId)?.unit.hp).toBe(7);
    expect(getLaneScores(result.state)[G][1]).toBe(9);
  });

  it("replays six turns with the production registry and identical legal plans", () => {
    function replay() {
      let state = match("TE-L11", G, 1, 31);
      const events: GameEvent[] = [];
      function command(cmd: Command) {
        const next = applyCommand(state, cmd);
        expect(next.error).toBeUndefined();
        state = next.state;
        events.push(...next.events);
      }
      for (let turn = 1; turn <= 6; turn++) {
        for (const side of [G, S] as const) {
          const lane = (turn % 3) as LaneIndex;
          const card = state.players[side].hand.find(({ definitionId }) =>
            getV3CardDefinition(definitionId, side)!.energy <= state.players[side].energy);
          if (card && unitsInLane(state.lanes[lane], side).length < 4) {
            command({ type: "QUEUE_PLAY", side, cardInstanceId: card.instanceId, lane });
          }
          command({ type: "LOCK_PLAN", side });
        }
        for (let step = 0; state.phase === "RESOLVE"; step++) {
          expect(step).toBeLessThan(40);
          const next = resolveNext(state);
          state = next.state;
          events.push(...next.events);
        }
      }
      expect(state.phase).toBe("FINISHED");
      expect(events.filter(({ type }) => type === "ABILITY_TRIGGERED").length).toBeGreaterThan(5);
      return { state, events };
    }
    expect(replay()).toEqual(replay());
  });
});
