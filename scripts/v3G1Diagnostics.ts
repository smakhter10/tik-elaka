import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { chooseNormalPlan, type V3PlanAudit } from "../src/ai/normalBot";
import { getV3CardDefinition, V3_STARTER_DECKS } from "../src/data/combatV3";
import { applyCommand, resolveNext } from "../src/engine/gameEngine";
import { createMatch, getPlayerView } from "../src/engine/gameState";
import { getLaneScores } from "../src/engine/scoring";
import type { GameEvent, LaneIndex, MatchState, PlannedPlay, Side } from "../src/engine/types";
import { validatePlan } from "../src/engine/validator";
import { newV3CombatState } from "../src/engine/v3Rules";
import { SIDES } from "./v3BalanceScenarios";

type Trace = Parameters<NonNullable<V3PlanAudit["search"]>>[0];
type Position = "empty" | "leading" | "trailing" | "hopeless" | "no-reply" | "full" | "immune" | "ward";
const positions: Position[] = ["empty", "leading", "trailing", "hopeless", "no-reply", "full", "immune", "ward"];

function checked(state: MatchState, command: Parameters<typeof applyCommand>[1]) {
  const next = applyCommand(state, command);
  if (next.error) throw new Error(next.error);
  return next.state;
}

function fixture(actor: Side, enemy: Side, initiative: Side, shape: Position) {
  const state = checked(createMatch({
    rules: "V3", guardianDeck: [...V3_STARTER_DECKS.GUARDIAN], shadowDeck: [...V3_STARTER_DECKS.SHADOW],
    locationIds: ["TE-L01", "TE-L05", "TE-L08"], revealOrder: [0, 1, 2], initialInitiative: initiative,
  }, 890699), { type: "START_MATCH" });
  state.turn = 6;
  for (const lane of state.lanes) lane.location.revealed = true;
  for (const side of SIDES) {
    const ids = side === actor
      ? [side === "GUARDIAN" ? "TE-001" : "TE-002", "TE-027", "TE-031", "TE-032", "TE-039"]
      : shape === "no-reply" ? [] : ["TE-040", "TE-017", "TE-039"];
    state.players[side].hand = ids.map((definitionId, index) => ({ definitionId, instanceId: `card-${side}-${index}` }));
    state.players[side].energy = 6;
    state.players[side].deck = [];
  }
  const add = (owner: Side, lane: LaneIndex, slot: number, definitionId: string, hp: number) => {
    const printed = getV3CardDefinition(definitionId, owner)!;
    state.lanes[lane].units[owner][slot] = {
      owner, lane, slot, definitionId, variantId: printed.id, attack: printed.attack, hp, maxHp: Math.max(hp, printed.hp),
      instanceId: `board-${owner}-${lane}-${slot}`, origin: "HAND", deploymentTurn: 5,
      deploymentSequence: state.nextDeploymentSequence++, flags: {}, combat: newV3CombatState(),
    };
  };
  add(actor, 0, 0, "TE-037", 8);
  add(enemy, 2, 0, "TE-037", 9);
  if (shape !== "empty") {
    add(actor, 1, 0, "TE-042", 2);
    add(actor, 1, 1, "TE-041", 3);
  }
  add(enemy, 1, 0, "TE-047", shape === "hopeless" ? 23 : shape === "trailing" ? 6 : 4);
  const protectedEnemy = state.lanes[1].units[enemy][0]!.combat!;
  if (shape === "immune") protectedEnemy.fullShield = { expiresAtTurnEnd: 6 };
  if (shape === "ward") protectedEnemy.ward = { amount: 3, expiresAtTurnEnd: 6 };
  if (shape === "full") {
    add(actor, 1, 2, "TE-044", 1);
    add(actor, 1, 3, "TE-048", 1);
  }
  return state;
}

function compare(position: MatchState, actor: Side, enemy: Side, plan: PlannedPlay[], reply: PlannedPlay[], hand?: Trace["responses"][number]["hand"]) {
  let state = structuredClone(position);
  if (hand) state.players[enemy].hand = hand;
  for (const [side, plays] of [[actor, plan], [enemy, reply]] as const) {
    for (const play of plays) state = checked(state, { type: "QUEUE_PLAY", side, ...play });
    state = checked(state, { type: "LOCK_PLAN", side });
  }
  const events: GameEvent[] = [];
  for (let step = 0; state.phase === "RESOLVE" && step < 32; step++) {
    const resolved = resolveNext(state);
    state = resolved.state;
    events.push(...resolved.events);
  }
  if (!state.result) throw new Error("Expected a completed fixture");
  const damage = events.filter((event) => event.type === "DAMAGE_RESOLVED" && event.actor === actor);
  return {
    winner: state.result.winner, claims: state.result.lanes.map((lane) => lane.claimedBy),
    scores: getLaneScores(state), actualDamage: damage.reduce((n, event) => n + (event.v3?.damage?.actualHpLost ?? 0), 0),
    preventedDamage: damage.reduce((n, event) => n + (event.v3?.damage?.prevented ?? 0), 0),
    overkill: damage.reduce((n, event) => n + (event.v3?.damage?.overkill ?? 0), 0),
  };
}

const rows = [];
for (const actor of SIDES) for (const initiative of SIDES) for (const shape of positions) {
  const enemy = actor === "GUARDIAN" ? "SHADOW" : "GUARDIAN";
  const position = fixture(actor, enemy, initiative, shape);
  const view = getPlayerView(position, actor);
  const leader = position.players[actor].hand[0]!;
  let trace!: Trace;
  let prior!: Parameters<V3PlanAudit["report"]>[0];
  const legacy = chooseNormalPlan(view, 0, undefined, {
    inspectCardId: leader.instanceId, report: (value) => { prior = value; },
  }, "legacy").plays;
  const strategic = chooseNormalPlan(view, 0, undefined, {
    inspectCardId: leader.instanceId, report: () => {}, search: (value) => { trace = value; },
  }).plays;
  const actual = chooseNormalPlan(getPlayerView(position, enemy)).plays;
  const leaders = ([0, 1, 2] as const).map((lane) => [{ cardInstanceId: leader.instanceId, lane }])
    .filter((plan) => validatePlan(position, actor, plan).ok);
  const alternatives = [
    { name: "pass", plan: [] }, { name: "legacy", plan: legacy }, { name: "strategic", plan: strategic },
    ...leaders.map((plan) => ({ name: `leader lane ${plan[0]!.lane}`, plan })),
  ];
  rows.push({
    actor, initiative, shape, start: getLaneScores(position),
    publicBoard: view.lanes, legacy: prior, strategic: trace,
    outcomes: alternatives.map(({ name, plan }) => ({
      name, plan, actualReply: compare(position, actor, enemy, plan, actual),
      forecasts: [compare(position, actor, enemy, plan, []),
        ...trace.responses.map((reply) => compare(position, actor, enemy, plan, reply.queue, reply.hand))],
    })),
  });
}
const output = process.argv[2] ?? "test-results/v3-balance-followup/TIN_ELAKA_COMBAT_V3_G1_CONTROLLED_AI.json";
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, JSON.stringify(rows, null, 2) + "\n");
console.log(`${rows.length} controlled leader decisions`);
