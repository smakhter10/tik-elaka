import { describe, expect, it } from "vitest";
import { V3_STARTER_DECKS, getV3CardDefinition } from "../../src/data/combatV3";
import { createMatch, getEventsForSide, getPlayerView } from "../../src/engine/gameState";
import { applyCommand, resolveNext } from "../../src/engine/gameEngine";
import { addAttack, findUnit } from "../../src/engine/helpers";
import { applyPlacementModifiers, applyPostEntryPlayHook, runLocationEndOfTurn } from "../../src/engine/locations";
import { chooseMoveDestination, moveUnitToLane } from "../../src/engine/movement";
import { getLaneScores } from "../../src/engine/scoring";
import { eligibleForV3Attack, selectReactivationTarget, selectV3Unit } from "../../src/engine/v3Actions";
import { V3Resolution, v3CombatCondition, type V3AbilityRegistry } from "../../src/engine/v3Combat";
import { newV3CombatState } from "../../src/engine/v3Rules";
import type { CardInstance, GameEvent, LaneIndex, MatchState, Side } from "../../src/engine/types";
import { resolveAuthoritativeTurn } from "../../src/multiplayer/server/combat";
import { addUnit, setHand } from "../helpers";

const G = "GUARDIAN";
const S = "SHADOW";

function match(location = "TE-L15", turn = 2) {
  const state = applyCommand(createMatch({
    guardianDeck: [...V3_STARTER_DECKS.GUARDIAN], shadowDeck: [...V3_STARTER_DECKS.SHADOW],
    rules: "V3", locationIds: [location, ...["TE-L01", "TE-L02", "TE-L03"].filter((id) => id !== location).slice(0, 2)],
    revealOrder: [0, 1, 2],
    initialInitiative: G,
  }, 7), { type: "START_MATCH" }).state;
  state.turn = turn;
  return state;
}

function echo(
  state: MatchState, side: Side, lane: LaneIndex, id = "TE-027", overrides: Partial<CardInstance> = {},
) {
  const def = getV3CardDefinition(id, side)!;
  return addUnit(state, side, lane, id, {
    variantId: def.id, attack: def.attack, hp: def.hp, maxHp: def.hp, combat: newV3CombatState(), ...overrides,
  });
}

describe("V3 final scoring", () => {
  it.each([11, 7, 6])("uses total points from all locations when claims tie (Guardian left with %i HP)", (guardianHp) => {
    const state = match("TE-L15", 6);
    echo(state, S, 0, "TE-042", { hp: 7, maxHp: 7 });
    echo(state, G, 1, "TE-042", { hp: 5, maxHp: 5 });
    echo(state, S, 1, "TE-042", { hp: 5, maxHp: 5 });
    echo(state, G, 2, "TE-042", { hp: guardianHp, maxHp: guardianHp });
    const resolved = resolveAuthoritativeTurn({ state, guardianActions: [], shadowActions: [] });
    const expectedWinner = guardianHp > 7 ? G : guardianHp < 7 ? S : "DRAW";
    expect(resolved.state.result).toMatchObject({
      winner: expectedWinner, claimed: { GUARDIAN: 1, SHADOW: 1 },
      locationPointsTiebreak: { GUARDIAN: guardianHp + 5, SHADOW: 12 },
    });
    expect(resolved.state.result?.lanes[1]?.claimedBy).toBe("NEUTRAL");
    expect(getPlayerView(resolved.state, S).result).toEqual(resolved.state.result);
    expect(resolved.events.find((event) => event.type === "MATCH_FINISHED")?.data?.winner).toBe(expectedWinner);
  });

  it("keeps the higher claim count ahead of the higher total", () => {
    const state = match("TE-L15", 6);
    echo(state, G, 0, "TE-027", { hp: 1 });
    echo(state, G, 1, "TE-027", { hp: 1 });
    echo(state, S, 2, "TE-042", { hp: 7, maxHp: 7 });
    state.phase = "RESOLVE";
    state.combatResolved = true;
    const result = resolveNext(state).state.result;
    expect(result).toMatchObject({ winner: G, claimed: { GUARDIAN: 2, SHADOW: 1 } });
    expect(result?.locationPointsTiebreak).toBeUndefined();
  });
});

function resolve(state: MatchState, registry?: V3AbilityRegistry) {
  const events: GameEvent[] = [];
  for (let step = 0; state.phase === "RESOLVE"; step++) {
    if (step >= 40) throw new Error("Resolution did not finish");
    const next = resolveNext(state, undefined, registry);
    state = next.state;
    events.push(...next.events);
  }
  return { state, events };
}

function commit(state: MatchState, side: Side, id: string, lane: LaneIndex) {
  const queued = applyCommand(state, { type: "QUEUE_PLAY", side, cardInstanceId: id, lane });
  expect(queued.error).toBeUndefined();
  const locked = applyCommand(queued.state, { type: "LOCK_PLAN", side });
  expect(locked.error).toBeUndefined();
  return locked.state;
}

describe("V3 shared resolution", () => {
  it.each([5, 6])("plays live V3.1 Shadow Shakib on turn %s with the correct Energy and bonuses", (turn) => {
    const state = match("TE-L15", turn);
    state.players.SHADOW.energy = turn;
    const [shakib, support] = setHand(state, S, ["TE-044", "TE-027"]);
    echo(state, G, 0, "TE-037");
    echo(state, G, 0, "TE-032");

    const heavy = applyCommand(state, { type: "QUEUE_PLAY", side: S, cardInstanceId: shakib!.instanceId, lane: 0 });
    expect(heavy.error).toBeUndefined();
    const split = applyCommand(heavy.state, { type: "QUEUE_PLAY", side: S, cardInstanceId: support!.instanceId, lane: 1 });
    expect(!!split.error).toBe(turn === 5);
    const committed = applyCommand(split.state, { type: "LOCK_PLAN", side: S });
    const both = applyCommand(committed.state, { type: "PASS", side: G });
    expect(both.state.phase).toBe("RESOLVE");
    expect(both.state.players.SHADOW.energy).toBe(0);
    const { events } = resolve(both.state);
    expect(events.some((event) => event.type === "LOCATION_TRIGGERED" && event.data?.location === "TE-L15")).toBe(true);
    expect(events.find((event) => event.type === "ATTACK_POOL" && event.actor === S && event.data?.lane === 0)?.data?.amount).toBe(9);
    expect(events.some((event) => event.type === "CARD_DEPLOYED" && event.sourceId === support!.instanceId)).toBe(turn === 6);
  });

  it("round-trips locked state and ordered events while keeping each side's private input out of the other view", () => {
    const state = match("TE-L15", 1);
    const [guardian] = setHand(state, G, ["TE-027"]);
    const [shadow] = setHand(state, S, ["TE-027"]);
    const guardianPlay = { type: "QUEUE_PLAY", side: G, cardInstanceId: guardian!.instanceId, lane: 0 } as const;
    const queued = applyCommand(state, guardianPlay);
    expect(queued.error).toBeUndefined();
    const duplicate = applyCommand(queued.state, guardianPlay);
    expect(duplicate).toMatchObject({ state: queued.state, events: [], error: expect.any(String) });
    expect(applyCommand(queued.state, { ...guardianPlay, side: S }).error).toBeDefined();
    const gLock = applyCommand(queued.state, { type: "LOCK_PLAN", side: G }).state;
    expect(applyCommand(gLock, { type: "LOCK_PLAN", side: G }).error).toBeDefined();
    const opposite = getPlayerView(gLock, S);
    expect(opposite).toMatchObject({ hand: [shadow], ownQueue: [], pendingCount: { GUARDIAN: 0, SHADOW: 0 }, energy: { GUARDIAN: 1 } });
    expect(opposite.lanes[1].location.definitionId).toBeNull();
    expect(opposite).not.toHaveProperty("rngState");
    expect(opposite).not.toHaveProperty("players");
    expect(getEventsForSide(queued.events, S)).toEqual([]);

    const locked = commit(gLock, S, shadow!.instanceId, 0);
    const resumed: MatchState = JSON.parse(JSON.stringify(locked));
    expect(resumed).toMatchObject({ phase: "RESOLVE", ruleVersion: "3.1", contentVersion: "1.0.0" });
    const first = resolve(locked);
    expect(JSON.parse(JSON.stringify(resolve(resumed)))).toEqual(JSON.parse(JSON.stringify(first)));
    expect(first.events.map((event) => event.id)).toEqual(first.events.map((event) => event.id).sort((a, b) => a - b));
    const draws = first.events.filter((event) => event.type === "CARD_DRAWN");
    expect(new Set(draws.map((event) => event.actor))).toEqual(new Set([G, S]));
    expect(getEventsForSide(first.events, S).filter((event) => event.type === "CARD_DRAWN"))
      .toEqual(draws.filter((event) => event.actor === S));
  });

  it("uses one snapshot and one batch for both sides and all lanes, including reciprocal lethal", () => {
    const state = match();
    const g = echo(state, G, 0, "TE-027", { hp: 1, deploymentTurn: 2 });
    const s = echo(state, S, 0, "TE-027", { hp: 1, deploymentTurn: 2 });
    const lone = echo(state, G, 2, "TE-027", { deploymentTurn: 2 });
    const events: GameEvent[] = [];
    new V3Resolution(state, events).basicCombat();
    const pools = events.filter(({ type }) => type === "ATTACK_POOL");
    expect(pools.map(({ actor, data }) => [actor, data?.lane, data?.amount])).toEqual([[G, 0, 1], [S, 0, 2], [G, 2, 1]]);
    expect(pools[2]?.v3?.damage).toEqual({ incoming: 1, unused: 1, prevented: 0, actualHpLost: 0, overkill: 0 });
    expect(state.removed.map(({ instanceId }) => instanceId).sort()).toEqual([g.instanceId, s.instanceId].sort());
    expect(findUnit(state, lone.instanceId)?.unit.hp).toBe(lone.maxHp);
    expect(lone.combat?.normalAttackUsedThisTurn).toBe(true);
    const batched = events.filter((event) => event.type === "ATTACK_POOL" || event.type === "HP_CHANGED" || event.type === "CHARACTER_REMOVED");
    expect(new Set(batched.map(({ v3 }) => v3?.batchId))).toEqual(new Set([pools[0]?.id]));
    expect(getLaneScores(state)).toEqual({ GUARDIAN: [0, 0, lone.hp], SHADOW: [0, 0, 0] });
  });

  it("places both sides before entries and excludes an entry casualty from the basic snapshot", () => {
    let state = match();
    const [g] = setHand(state, G, ["TE-027"]);
    const [s] = setHand(state, S, ["TE-048"]);
    state = commit(commit(state, G, g!.instanceId, 0), S, s!.instanceId, 0);
    const registry: V3AbilityRegistry = {
      "TE-027:guardian:ability": { ON_DEPLOY: (ctx) => ctx.direct(s!.instanceId, 2) },
      "TE-048:shadow:ability": { ON_DEPLOY: () => { throw new Error("A destroyed unit ran entry"); } },
    };
    const result = resolve(state, registry);
    expect(result.events.filter(({ type }) => type === "CARD_DEPLOYED").map(({ actor }) => actor)).toEqual([G, S]);
    expect(result.events.filter(({ type }) => type === "ATTACK_POOL").map(({ actor }) => actor)).toEqual([G]);
    expect(result.events.findIndex(({ type }) => type === "CHARACTER_REMOVED")).toBeLessThan(
      result.events.findIndex(({ type }) => type === "ATTACK_POOL"),
    );
  });

  it("validates and pays the V3 printed cost in the shared plan", () => {
    const state = match("TE-L11", 5);
    const [card] = setHand(state, G, ["TE-001"]);
    state.players[G].energy = 5;
    const command = { type: "QUEUE_PLAY", side: G, cardInstanceId: card!.instanceId, lane: 0 } as const;
    expect(applyCommand(state, command).error).toMatch(/need 6/);
    state.players[G].energy = 6;
    const locked = commit(state, G, card!.instanceId, 0);
    expect(locked.phase).toBe("PLAN");
    expect(locked.players[G]).toMatchObject({ energy: 6, pending: [], hand: [card] });
    expect(getPlayerView(locked, S)).toMatchObject({ handCount: { GUARDIAN: 1 }, pendingCount: { GUARDIAN: 0 } });
    expect(getPlayerView(locked, G).ownQueue).toEqual([{ cardInstanceId: card!.instanceId, lane: 0 }]);
    const both = applyCommand(locked, { type: "PASS", side: S });
    expect(both.state.players[G]).toMatchObject({ energy: 0, hand: [] });
    const result = resolve(both.state);
    expect(findUnit(result.state, card!.instanceId)?.unit).toMatchObject({
      hp: 2, maxHp: 2, attack: 0, variantId: "TE-001:guardian",
    });
    const pool = result.events.find((event) => event.type === "ATTACK_POOL");
    expect(pool?.data).toMatchObject({ amount: 0, attackerIds: [card!.instanceId] });
  });

  it("overflows by current HP then original deployment order without crossing lanes", () => {
    const state = match();
    const first = echo(state, S, 0, "TE-042", { hp: 2, slot: 2 });
    const second = echo(state, S, 0, "TE-027", { hp: 2, slot: 0 });
    const third = echo(state, S, 0, "TE-053", { hp: 4 });
    const distant = echo(state, S, 1);
    const events: GameEvent[] = [];
    const ctx = new V3Resolution(state, events);
    expect(ctx.overflow(G, 0, 5)).toMatchObject({ incoming: 5, actualHpLost: 5, overkill: 0, unused: 0 });
    expect(state.removed).toEqual([first, second]);
    expect(events.filter(({ type }) => type === "HP_CHANGED").map(({ targetIds }) => targetIds?.[0]))
      .toEqual([first.instanceId, second.instanceId, third.instanceId]);
    expect(ctx.overflow(G, 0, 8)).toMatchObject({ actualHpLost: 3, overkill: 5, unused: 0 });
    expect(distant.hp).toBe(distant.maxHp);
  });

  it("reactivates the oldest tied eligible ally once, preserves movement, and expires", () => {
    const state = match();
    const support = echo(state, G, 0, "TE-050", { deploymentTurn: 2 });
    const oldest = echo(state, G, 0, "TE-027", { slot: 3 });
    echo(state, G, 0, "TE-027");
    const events: GameEvent[] = [];
    const ctx = new V3Resolution(state, events);
    const token = ctx.summon(support.instanceId, 0)!;
    expect(selectReactivationTarget(state, support, 0)).toBeUndefined();
    expect(selectReactivationTarget(state, support, 2)).toBe(oldest);
    expect(ctx.reactivate(support.instanceId, token.instanceId)).toBe(false);
    expect(ctx.reactivate(oldest.instanceId, support.instanceId)).toBe(false);
    expect(ctx.reactivate(support.instanceId, oldest.instanceId)).toBe(true);
    expect(ctx.reactivate(support.instanceId, oldest.instanceId)).toBe(false);
    expect(events.some(({ type }) => type === "HP_CHANGED")).toBe(false);
    echo(state, S, 1, "TE-042", { hp: 6, maxHp: 6 });
    expect(moveUnitToLane(state, events, oldest, 1)).toBe(true);
    expect(oldest.combat?.reactivatedThisTurn).toBe(true);
    ctx.basicCombat();
    ctx.basicCombat();
    const pools = events.filter(({ type }) => type === "ATTACK_POOL");
    expect(pools.filter(({ data }) => (data?.attackerIds as string[]).includes(oldest.instanceId))).toHaveLength(1);
    expect(pools.find(({ data }) => data?.lane === 1)?.data?.amount).toBe(1);
    expect(events.some(({ type }) => type === "ABILITY_TRIGGERED")).toBe(false);
    state.phase = "RESOLVE";
    state.combatResolved = true;
    const next = resolveNext(state).state;
    const survivor = findUnit(next, oldest.instanceId)!.unit;
    expect(survivor.combat).toMatchObject({ reactivatedThisTurn: false, normalAttackUsedThisTurn: false });
    expect(eligibleForV3Attack(survivor, next.turn)).toBe(false);
  });

  it("does not attack with a reactivated ally killed before combat", () => {
    const state = match();
    const source = echo(state, G, 0, "TE-017");
    const ally = echo(state, G, 0);
    const events: GameEvent[] = [];
    const ctx = new V3Resolution(state, events);
    expect(ctx.reactivate(source.instanceId, ally.instanceId)).toBe(true);
    ctx.direct(ally.instanceId, ally.hp);
    ctx.basicCombat();
    expect(events.filter(({ type }) => type === "ATTACK_POOL")).toEqual([]);
  });

  it("preserves carried state on movement and respects reservations for moves and summons", () => {
    const state = match();
    const caster = echo(state, G, 0, "TE-017");
    const traveler = echo(state, G, 0, "TE-042", { hp: 3 });
    const events: GameEvent[] = [];
    const ctx = new V3Resolution(state, events);
    expect(ctx.reactivate(caster.instanceId, traveler.instanceId)).toBe(true);
    ctx.ward(traveler.instanceId, 2);
    ctx.shield(traveler.instanceId);
    ctx.modifyAttack(traveler.instanceId, 1);
    traveler.combat!.abilityUses["TE-042:guardian:ability"] = 1;
    const combat = structuredClone(traveler.combat);
    state.players[G].pending = Array.from({ length: 4 }, (_, i) => ({
      cardInstanceId: `reservation-${i}`, lane: 1, owner: G, definitionId: "TE-027",
    }));
    expect(moveUnitToLane(state, events, traveler, 1)).toBe(false);
    expect(ctx.summon(caster.instanceId, 1)).toBeNull();
    state.players[G].pending.pop();
    expect(moveUnitToLane(state, events, traveler, 1)).toBe(true);
    expect(traveler).toMatchObject({ lane: 1, hp: 3, maxHp: 5, attack: 4, deploymentTurn: 1, combat });
    expect(ctx.summon(caster.instanceId, 1)).toBeNull();
    const token = ctx.summon(caster.instanceId, 0);
    expect(token).toMatchObject({ definitionId: null, origin: "SUMMON", attack: 0, hp: 1 });
    expect(eligibleForV3Attack(token!, state.turn)).toBe(false);
    expect(events.some(({ type }) => type === "ABILITY_TRIGGERED")).toBe(false);
  });
});

describe("V3 reactions and scoring", () => {
  it("queues only surviving HP loss, records a once-per-match use, and resolves a chained reaction", () => {
    const state = match("TE-L08");
    const earlier = echo(state, G, 0, "TE-042");
    const later = echo(state, S, 0, "TE-042");
    const ran: string[] = [];
    const events: GameEvent[] = [];
    const ctx = new V3Resolution(state, events, {
      "TE-042:guardian:ability": { ON_DAMAGE_SURVIVED: (ctx, source) => {
        ran.push(source.instanceId);
        ctx.overflow(G, 0, 3);
      } },
      "TE-042:shadow:ability": { ON_DAMAGE_SURVIVED: (ctx, source) => {
        ran.push(source.instanceId);
        ctx.overflow(S, 0, 1);
      } },
    });
    expect(ctx.direct(earlier.instanceId, 2).actualHpLost).toBe(0);
    expect(ran).toEqual([]);
    ctx.direct(earlier.instanceId, 1);
    expect(ran).toEqual([earlier.instanceId, later.instanceId]);
    expect(earlier.combat?.abilityUses["TE-042:guardian:ability"]).toBe(1);
    expect(later.combat?.oncePerMatchFlags["TE-042:shadow:ability"]).toBe(true);
    expect(ctx.direct(later.instanceId, 1).actualHpLost).toBe(1);
    expect(ran).toHaveLength(2);
    expect(events.filter(({ type }) => type === "ABILITY_TRIGGERED").every(({ v3 }) => !!v3?.batchId)).toBe(true);
  });

  it("skips a queued reaction if an earlier reaction kills its source", () => {
    const state = match();
    const first = echo(state, G, 0, "TE-042");
    const second = echo(state, S, 0, "TE-042", { hp: 2 });
    const ran: string[] = [];
    const ctx = new V3Resolution(state, [], {
      "TE-042:guardian:ability": { ON_DAMAGE_SURVIVED: (ctx, source) => {
        ran.push(source.instanceId);
        ctx.direct(second.instanceId, 2);
      } },
      "TE-042:shadow:ability": { ON_DAMAGE_SURVIVED: (_ctx, source) => { ran.push(source.instanceId); } },
    });
    ctx.directGroup([{ targetId: second.instanceId, amount: 1 }, { targetId: first.instanceId, amount: 1 }]);
    expect(ran).toEqual([first.instanceId]);
    expect(second.combat?.abilityUses["TE-042:shadow:ability"]).toBe(1);
    expect(findUnit(state, second.instanceId)).toBeNull();
  });

  it("resolves damage reactions before selecting a drain target and skips healing if the source dies", () => {
    const state = match();
    const source = echo(state, G, 0, "TE-009", { hp: 1 });
    const recipient = echo(state, G, 0, "TE-027", { hp: 1 });
    const enemy = echo(state, S, 0, "TE-042");
    const ctx = new V3Resolution(state, [], {
      "TE-042:shadow:ability": { ON_DAMAGE_SURVIVED: (ctx) => { ctx.direct(source.instanceId, 1); } },
    });
    const drain = ctx.lifeDrain(source.instanceId, enemy.instanceId, 2, () => {
      throw new Error("Healing was selected for a dead source");
    });
    expect(drain).toMatchObject({ damage: { actualHpLost: 2 }, actualHpHealed: 0 });
    expect(recipient.hp).toBe(1);
  });

  it("uses the survivor's current lane for a reaction and respects protection there", () => {
    const state = match();
    const first = echo(state, G, 0, "TE-042");
    const second = echo(state, S, 0, "TE-042");
    const protectedUnit = echo(state, G, 1, "TE-027");
    const events: GameEvent[] = [];
    const ctx = new V3Resolution(state, events, {
      "TE-042:guardian:ability": { ON_DAMAGE_SURVIVED: (ctx) => {
        moveUnitToLane(ctx.state, ctx.events, second, 1);
      } },
      "TE-042:shadow:ability": { ON_DAMAGE_SURVIVED: (ctx, unit) => { ctx.overflow(S, unit.lane, 4); } },
    });
    ctx.shield(protectedUnit.instanceId);
    ctx.directGroup([{ targetId: first.instanceId, amount: 1 }, { targetId: second.instanceId, amount: 1 }]);
    expect(second.lane).toBe(1);
    expect(protectedUnit.hp).toBe(protectedUnit.maxHp);
    expect(protectedUnit.combat?.fullShield).toBeUndefined();
    expect(events.find((event) => event.type === "DAMAGE_RESOLVED" && event.sourceId === second.instanceId)?.v3)
      .toMatchObject({ sourceLane: 1, damage: { prevented: 4, actualHpLost: 0 } });
  });

  it("runs final character and location effects before scoring and only counts successful capped uses", () => {
    const state = match("TE-L02", 6);
    const unit = echo(state, G, 0, "TE-047", { hp: 1 });
    const other = echo(state, S, 0, "TE-053", { hp: 2 });
    state.phase = "RESOLVE";
    state.combatResolved = true;
    const result = resolveNext(state, undefined, {
      "TE-047:guardian:ability": { END_OF_TURN: (ctx, src) => {
        expect(ctx.countUse(src, "REINFORCEMENT_APPLIED", 0)).toBe(false);
        ctx.countUse(src, "REINFORCEMENT_APPLIED", ctx.reinforce(src.instanceId, 1));
      } },
    });
    expect(result.state.result?.lanes[0]).toMatchObject({ guardianScore: 5, shadowScore: 5, claimedBy: "NEUTRAL" });
    expect(findUnit(result.state, unit.instanceId)?.unit.combat?.abilityUses["TE-047:guardian:ability"]).toBe(1);
    expect(result.events.at(-1)?.type).toBe("MATCH_FINISHED");
    expect(findUnit(result.state, other.instanceId)?.unit.hp).toBe(5);
    const capped = match("TE-L15", 6);
    const tisha = echo(capped, G, 0, "TE-047");
    tisha.combat!.abilityUses["TE-047:guardian:ability"] = 2;
    const ctx = new V3Resolution(capped, [], {
      "TE-047:guardian:ability": { END_OF_TURN: () => { throw new Error("A capped ability executed"); } },
    });
    ctx.runAbility("END_OF_TURN", tisha);
  });

  it("replays seeded faction decks with identical ordered events and final state", () => {
    function replay() {
      const config = {
        rules: "V3" as const, guardianDeck: [...V3_STARTER_DECKS.GUARDIAN], shadowDeck: [...V3_STARTER_DECKS.SHADOW],
      };
      const start = applyCommand(createMatch(config, 20260809), { type: "START_MATCH" });
      let state = start.state;
      const events = [...start.events];
      for (let turn = 1; turn <= 6; turn++) {
        for (const side of [G, S] as const) {
          let placed = false;
          for (const card of state.players[side].hand) {
            const queued = applyCommand(state, {
              type: "QUEUE_PLAY", side, cardInstanceId: card.instanceId, lane: ((turn - 1) % 3) as LaneIndex,
            });
            if (queued.error) continue;
            state = queued.state;
            events.push(...queued.events);
            placed = true;
            break;
          }
          const locked = applyCommand(state, { type: placed ? "LOCK_PLAN" : "PASS", side });
          expect(locked.error).toBeUndefined();
          state = locked.state;
          events.push(...locked.events);
        }
        const resolved = resolve(state);
        state = resolved.state;
        events.push(...resolved.events);
      }
      expect(state.phase).toBe("FINISHED");
      expect(getPlayerView(state, G).result).toEqual(state.result);
      return { state, events };
    }
    expect(replay()).toEqual(replay());
  });
});

describe("V3 protection and support", () => {
  it.each(["basic", "direct", "overflow", "location"] as const)("full shield prevents %s HP loss without consuming wards", (mode) => {
    const state = match("TE-L08");
    echo(state, G, 0, "TE-040", { deploymentTurn: 2 });
    const target = echo(state, S, 0, "TE-042");
    const events: GameEvent[] = [];
    const ctx = new V3Resolution(state, events);
    ctx.ward(target.instanceId, 2);
    ctx.shield(target.instanceId);
    if (mode === "basic") ctx.basicCombat();
    if (mode === "direct") ctx.direct(target.instanceId, 10);
    if (mode === "location") ctx.directGroup([{ targetId: target.instanceId, amount: 10 }], "location");
    if (mode === "overflow") ctx.overflow(G, 0, 10);
    expect(target.hp).toBe(target.maxHp);
    expect(target.combat?.ward?.amount).toBe(2);
    expect(target.combat?.fullShield).toBeUndefined();
    expect(state.lanes[0].location.counters[S]).toBe(0);
    expect(events.find(({ type }) => type === "DAMAGE_RESOLVED")?.v3?.damage?.actualHpLost).toBe(0);
    expect(events.find(({ type, data }) => type === "SHIELD_CHANGED" && data?.action === "consumed")?.targetIds)
      .toEqual([target.instanceId]);
  });

  it("applies lane Ward first, then the stronger character Ward, and spends both from overflow", () => {
    const state = match("TE-L08");
    const shielded = echo(state, S, 0, "TE-027", { hp: 8, maxHp: 8 });
    const first = echo(state, S, 0, "TE-042", { hp: 2 });
    const second = echo(state, S, 0, "TE-053", { hp: 4 });
    const events: GameEvent[] = [];
    const ctx = new V3Resolution(state, events);
    ctx.shield(shielded.instanceId);
    ctx.ward(first.instanceId, 1);
    ctx.ward(first.instanceId, 2);
    expect(ctx.ward(first.instanceId, 1)).toBe(false);
    expect(ctx.overflow(G, 0, 7)).toEqual({ incoming: 7, prevented: 4, actualHpLost: 3, overkill: 0, unused: 0 });
    expect(events.filter(({ type }) => type === "DAMAGE_PREVENTED").map(({ v3 }) => v3?.prevention))
      .toEqual(["LOCATION_WARD", "CHARACTER_WARD"]);
    expect(shielded.hp).toBe(8);
    expect(shielded.combat?.fullShield).toBe(true);
    expect(first.hp).toBe(0);
    expect(second.hp).toBe(3);
    expect(first.combat?.ward).toBeUndefined();
  });

  it("selects grouped direct targets in deployment order and consumes each Ward only when reached", () => {
    const state = match("TE-L08");
    const oldest = echo(state, S, 0, "TE-042");
    const later = echo(state, S, 0, "TE-053");
    const ctx = new V3Resolution(state, []);
    ctx.ward(oldest.instanceId, 2);
    ctx.ward(later.instanceId, 3);
    ctx.directGroup([{ targetId: later.instanceId, amount: 2 }, { targetId: oldest.instanceId, amount: 2 }]);
    expect(oldest.combat?.ward?.amount).toBe(2);
    expect(later.combat?.ward).toBeUndefined();
    expect([oldest.hp, later.hp]).toEqual([4, 5]);
  });

  it("caps healing, reinforces missing HP consistently, and drains only actual HP without resurrection", () => {
    const state = match();
    const source = echo(state, G, 0, "TE-009", { hp: 1, maxHp: 4 });
    const ally = echo(state, G, 0, "TE-042", { hp: 1 });
    const victim = echo(state, S, 0, "TE-027");
    const untouched = echo(state, S, 0, "TE-053");
    const ctx = new V3Resolution(state, []);
    expect(ctx.reinforce(source.instanceId, 2)).toBe(2);
    expect([source.hp, source.maxHp]).toEqual([3, 6]);
    expect(selectV3Unit([source, ally], "MOST_INJURED")).toBe(ally);
    expect(ctx.lifeDrain(source.instanceId, victim.instanceId, 9, () => ally.instanceId)).toMatchObject({
      damage: { actualHpLost: 1, overkill: 8 }, actualHpHealed: 1,
    });
    expect(untouched.hp).toBe(untouched.maxHp);
    expect(ctx.heal(victim.instanceId, 10)).toBe(0);
    expect(ctx.reinforce(victim.instanceId, 10)).toBe(0);
    ctx.shield(untouched.instanceId);
    expect(ctx.lifeDrain(source.instanceId, untouched.instanceId, 2).actualHpHealed).toBe(0);
    expect(ctx.healGroup([ally.instanceId, ally.instanceId, source.instanceId], 100).map(({ actualHpHealed }) => actualHpHealed))
      .toEqual([3, 3]);
  });

  it("expires temporary Attack while keeping protection until damage reaches it next turn", () => {
    const state = match();
    const unit = echo(state, G, 0, "TE-022");
    const events: GameEvent[] = [];
    const ctx = new V3Resolution(state, events);
    ctx.modifyAttack(unit.instanceId, -8);
    ctx.modifyAttack(unit.instanceId, 3);
    expect(unit.attack).toBe(0);
    ctx.copyAttack(unit.instanceId, 10, 5);
    expect(unit.attack).toBe(0);
    ctx.modifyAttack(unit.instanceId, 7);
    expect(unit.attack).toBe(7); // Printed/copy cap applies before the net +2.
    ctx.shield(unit.instanceId);
    ctx.ward(unit.instanceId, 2);
    expect(eligibleForV3Attack(unit, state.turn)).toBe(false);
    state.phase = "RESOLVE";
    state.combatResolved = true;
    const result = resolveNext(state);
    const settled = findUnit(result.state, unit.instanceId)!.unit;
    expect(result.state.turn).toBe(state.turn + 1);
    expect(settled.attack).toBe(2);
    expect(settled.combat?.ward?.amount).toBe(2);
    expect(settled.combat?.fullShield).toBe(true);
    expect(result.events.some((event) => event.type === "SHIELD_CHANGED" || event.type === "WARD_CHANGED")).toBe(false);
    const damage = new V3Resolution(result.state, []);
    expect(damage.direct(unit.instanceId, 0).prevented).toBe(0);
    expect(settled.combat?.fullShield).toBe(true);
    expect(damage.direct(unit.instanceId, 8)).toMatchObject({ prevented: 8, actualHpLost: 0 });
    expect(settled.combat?.fullShield).toBeUndefined();
    expect(settled.combat?.ward?.amount).toBe(2);
    expect(damage.direct(unit.instanceId, 1)).toMatchObject({ prevented: 1, actualHpLost: 0 });
    expect(settled.combat?.ward).toBeUndefined();
    expect(damage.direct(unit.instanceId, 1).actualHpLost).toBe(1);
  });

  it("does not break personal protection in an immune location", () => {
    const state = match("TE-L09");
    const target = echo(state, S, 0, "TE-042");
    const ctx = new V3Resolution(state, []);
    ctx.shield(target.instanceId);
    ctx.ward(target.instanceId, 2);
    expect(ctx.direct(target.instanceId, 8)).toMatchObject({ prevented: 8, actualHpLost: 0 });
    expect(ctx.overflow(G, 0, 8)).toMatchObject({ unused: 8, actualHpLost: 0 });
    expect(target.combat).toMatchObject({ fullShield: true, ward: { amount: 2 } });
  });

  it("computes conditions on one snapshot and suppresses reactivated attackers", () => {
    const state = match();
    const suppressor = echo(state, S, 0, "TE-053", { deploymentTurn: 2 });
    const old = echo(state, G, 0, "TE-006");
    const support = echo(state, G, 0, "TE-017", { deploymentTurn: 2 });
    const events: GameEvent[] = [];
    const ctx = new V3Resolution(state, events, {
      "TE-006:guardian:ability": { COMBAT_START: () => { throw new Error("Reactivated Echo replayed its combat bonus"); } },
      "TE-053:shadow:ability": { COMBAT_START: (snapshot, source) => {
        expect(v3CombatCondition(snapshot, source, "ENEMIES_OUTNUMBER_ALL_ALLIES_HERE")).toBe(true);
        expect(snapshot.find(({ instanceId }) => instanceId === old.instanceId)).toMatchObject({ eligible: true, attack: 4 });
        return snapshot.filter((unit) => unit.lane === source.lane && unit.owner !== source.owner && unit.eligible)
          .map(({ instanceId }) => ({ targetId: instanceId, amount: -1 }));
      } },
    });
    ctx.reactivate(support.instanceId, old.instanceId);
    ctx.basicCombat();
    expect(events.find(({ type, actor }) => type === "ATTACK_POOL" && actor === G)?.data?.amount).toBe(4);
    expect(events.find(({ type, actor }) => type === "ATTACK_POOL" && actor === S)?.data?.amount).toBe(suppressor.attack);
  });
});

describe("V3 location compatibility", () => {
  const scheduled = [
    ["TE-L01", 2, 1], ["TE-L02", 6, 3], ["TE-L04", 2, 0], ["TE-L06", 4, 2],
    ["TE-L07", 6, 3], ["TE-L12", 3, 0], ["TE-L13", 2, 2], ["TE-L14", 4, -2],
    ["TE-L16", 2, 1], ["TE-L17", 4, 1], ["TE-L18", 4, 0],
  ] as const;
  it.each(scheduled)("keeps %s scheduled behavior when resolving V3", (location, turn, delta) => {
    const state = match(location, turn);
    const local = echo(state, G, 0, "TE-001", { hp: 3, maxHp: location === "TE-L17" ? 3 : 5 });
    if (location === "TE-L06") echo(state, S, 0, "TE-042", { hp: 3 });
    if (location === "TE-L07" || location === "TE-L14" || location === "TE-L18") {
      echo(state, G, 0, "TE-037", { hp: 1 });
      echo(state, G, 0, "TE-018", { hp: 1 });
    }
    const events: GameEvent[] = [];
    const adjacent = location === "TE-L12" ? echo(state, G, 1, "TE-042", { hp: 1 }) : undefined;
    runLocationEndOfTurn(state, events);
    expect(local.hp).toBe(3 + delta);
    if (location === "TE-L04") expect(local.lane).toBe(1);
    if (location === "TE-L12") expect(adjacent?.hp).toBe(3);
    if (location === "TE-L18") expect(state.players[G].nextTurnBonusEnergy).toBe(1);
    if (location === "TE-L07") expect(local.maxHp).toBe(8); // V3 E6, E5, and E4 are distinct.
    if (location === "TE-L16") {
      state.turn = 5;
      runLocationEndOfTurn(state, events);
      expect(local.hp).toBe(5);
    }
    expect(events.some((event) => event.type === "LOCATION_TRIGGERED" && event.data?.location === location)).toBe(true);
  });

  it.each([
    ["TE-L03", 2], ["TE-L10", 1], ["TE-L11", 2], ["TE-L15", 0],
  ] as const)("keeps %s movement or placement modifiers", (location, hpGain) => {
    const state = match(location);
    const unit = echo(state, G, location === "TE-L03" ? 1 : 0, "TE-001");
    const events: GameEvent[] = [];
    if (location === "TE-L03" || location === "TE-L10") {
      expect(moveUnitToLane(state, events, unit, unit.lane === 0 ? 1 : 0)).toBe(true);
    } else {
      applyPlacementModifiers(state, events, unit, 0, G, location === "TE-L11" ? 2 : 6);
    }
    expect(unit.maxHp).toBe(2 + hpGain);
    expect(unit.hp).toBe(unit.maxHp);
    expect(unit.attack).toBe(location === "TE-L15" ? 2 : 0);
    expect(events.some((event) => event.type === "LOCATION_TRIGGERED" && event.data?.location === location)).toBe(true);
  });

  it("keeps TE-L05 on the original placement lane and TE-L08/09 protection on living targets", () => {
    const state = match("TE-L05");
    const handCount = state.players[G].hand.length;
    const unit = echo(state, G, 0);
    expect(moveUnitToLane(state, [], unit, 1)).toBe(true);
    applyPostEntryPlayHook(state, [], unit.instanceId, 0, G, 2);
    expect(state.players[G].hand).toHaveLength(handCount + 1);
    for (const [location, prevented] of [["TE-L08", 2], ["TE-L09", 3]] as const) {
      const guarded = match(location);
      const target = echo(guarded, S, 0, "TE-042");
      const ctx = new V3Resolution(guarded, []);
      expect(ctx.direct(target.instanceId, 3)).toMatchObject({ prevented, actualHpLost: 3 - prevented });
      expect(target.hp).toBe(1 + prevented);
    }
  });

  it("lets Jolbon break a shield and chooses adjacent lanes left on ties", () => {
    const state = match("TE-L14", 4);
    const primary = echo(state, G, 0, "TE-042");
    echo(state, G, 0);
    echo(state, S, 1, "TE-042");
    const traveler = echo(state, G, 1);
    expect(chooseMoveDestination(state, traveler, "LOWER_ADJACENT_ENEMY_SCORE")).toBe(0);
    new V3Resolution(state, []).shield(primary.instanceId);
    state.phase = "RESOLVE";
    state.combatResolved = true;
    const result = resolveNext(state);
    expect(result.events.find((event) => event.type === "DAMAGE_PREVENTED")?.v3?.prevention).toBe("FULL_SHIELD");
    expect(result.events.some((event) => event.type === "SHIELD_CHANGED" && event.data?.action === "consumed")).toBe(true);
    expect(findUnit(result.state, primary.instanceId)?.unit).toMatchObject({ hp: 5 });
    expect(findUnit(result.state, primary.instanceId)?.unit.combat?.fullShield).toBeUndefined();
  });
});
