import { V3_STARTER_DECKS, getV3CardDefinition } from "../src/data/combatV3";
import { applyCommand, resolveNext } from "../src/engine/gameEngine";
import { createMatch } from "../src/engine/gameState";
import { getLaneScores } from "../src/engine/scoring";
import type { CardInstance, GameEvent, MatchState, Side } from "../src/engine/types";
import { newV3CombatState } from "../src/engine/v3Rules";
import { auditBoard } from "./v3BalanceMatch";
import { SIDES } from "./v3BalanceScenarios";

function checked(state: MatchState, command: Parameters<typeof applyCommand>[1]) {
  const result = applyCommand(state, command);
  if (result.error) throw new Error(result.error);
  return result.state;
}

/** Synthetic, fixed turn-six boards. Only the leader plays change between runs. */
export function leaderDiagnostics(seed: number) {
  const results = [];
  for (const board of ["Behind", "Close"]) for (const location of ["TE-L05", "TE-L08", "TE-L09"]) for (const initiative of SIDES) {
    const original = checked(createMatch({
      rules: "V3", guardianDeck: [...V3_STARTER_DECKS.GUARDIAN], shadowDeck: [...V3_STARTER_DECKS.SHADOW],
      locationIds: ["TE-L01", location, "TE-L17"], revealOrder: [0, 1, 2], initialInitiative: initiative,
    }, seed), { type: "START_MATCH" });
    original.turn = 6;
    for (const lane of original.lanes) {
      lane.location.revealed = true;
      lane.location.revealTurn = lane.lane + 1;
    }
    for (const side of SIDES) {
      original.players[side].energy = 6;
      original.players[side].deck = [];
      original.players[side].hand = [{
        instanceId: `leader-${side}`, definitionId: side === "GUARDIAN" ? "TE-001" : "TE-002",
      }];
    }
    const add = (side: Side, lane: 0 | 1 | 2, slot: number, id: string, hp?: number) => {
      const def = getV3CardDefinition(id, side)!;
      const card: CardInstance = {
        instanceId: `fixture-${side}-${lane}-${slot}`, owner: side, slot, lane,
        origin: "HAND", definitionId: id, variantId: def.id, attack: def.attack,
        hp: hp ?? def.hp, maxHp: def.hp, deploymentTurn: 5,
        deploymentSequence: original.nextDeploymentSequence++, flags: {}, combat: newV3CombatState(),
      };
      original.lanes[lane].units[side][slot] = card;
    };
    add("GUARDIAN", 0, 0, "TE-037");
    add("SHADOW", 2, 0, "TE-037");
    add("GUARDIAN", 1, 0, "TE-027", 1);
    add("GUARDIAN", 1, 1, "TE-042", 3);
    add("SHADOW", 1, 0, "TE-047");
    add("SHADOW", 1, 1, "TE-037", board === "Close" ? 3 : 6);
    const initialScores = getLaneScores(original);
    const base = initialScores.GUARDIAN[1] - initialScores.SHADOW[1];
    for (const [bonbibi, chhayaraj] of [[false, false], [true, false], [false, true], [true, true]]) {
      let state = structuredClone(original);
      if (bonbibi) state = checked(state, { type: "QUEUE_PLAY", side: "GUARDIAN", cardInstanceId: "leader-GUARDIAN", lane: 1 });
      if (chhayaraj) state = checked(state, { type: "QUEUE_PLAY", side: "SHADOW", cardInstanceId: "leader-SHADOW", lane: 1 });
      for (const side of SIDES) state = checked(state, { type: "LOCK_PLAN", side });
      const events: GameEvent[] = [];
      for (let step = 0; state.phase === "RESOLVE"; step++) {
        if (step >= 40) throw new Error(`Stalled leader fixture at ${location}/${initiative}`);
        const result = resolveNext(state);
        state = result.state;
        events.push(...result.events);
        auditBoard(state);
      }
      if (!state.result) throw new Error("Leader fixture produced no result");
      const score = state.result.lanes[1]!;
      const direct = events.filter((event) => event.type === "DAMAGE_RESOLVED" && event.sourceId === "leader-SHADOW");
      const shadowPool = events.find((event) => event.type === "ATTACK_POOL" &&
        (event.data?.attackerIds as string[]).includes("leader-SHADOW"));
      const healing = events.filter((event) => event.type === "HP_CHANGED" && event.data?.reason === "heal" &&
        event.sourceId === "leader-GUARDIAN").reduce((sum, event) => sum + event.after! - event.before!, 0);
      results.push({
        board, location, initiative, bonbibi, chhayaraj, winner: state.result.winner, lane: score.claimedBy,
        guardianHp: score.guardianScore, shadowHp: score.shadowScore, marginShift: score.guardianScore - score.shadowScore - base,
        bonbibiHealing: healing, shielded: events.filter((event) => event.type === "SHIELD_CHANGED" &&
          event.sourceId === "leader-GUARDIAN" && event.data?.action === "applied").length,
        chhayarajDirect: direct.reduce((sum, event) => sum + event.v3!.damage!.actualHpLost, 0),
        chhayarajPrevented: direct.reduce((sum, event) => sum + event.v3!.damage!.prevented, 0),
        chhayarajAttack: shadowPool?.data?.amount ?? 0,
        chhayarajDiedBeforeBasic: chhayaraj && !shadowPool && state.removed.some((unit) => unit.instanceId === "leader-SHADOW"),
      });
    }
  }
  return results;
}
