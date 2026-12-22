import type {
  CardInstance,
  Command,
  CommandResult,
  GameEvent,
  LaneIndex,
  MatchState,
  PendingPlay,
  Side,
} from "./types";
import {
  SIDES,
  addPower,
  allUnits,
  availableSlots,
  cloneState,
  drawCards,
  findUnit,
  firstFreeSlot,
  getCardDef,
  otherSide,
  pushEvent,
  unitLabel,
} from "./helpers";
import { getCardDefinition, getLocationDefinition } from "../data/index";
import { validatePlan, isPermutationOfQueue } from "./validator";
import { resolveFinalScores, makeConcessionResult, getLaneScores } from "./scoring";
import { applyEffectList, abilityTriggerMessage } from "./effects";
import {
  applyPlacementModifiers,
  applyPostEntryPlayHook,
  runLocationEndOfTurn,
} from "./locations";

/* ------------------------------------------------------------------ */
/* Turn start / reveal / prepare                                       */
/* ------------------------------------------------------------------ */

export function beginTurn(state: MatchState, events: GameEvent[]): void {
  pushEvent(state, events, {
    type: "TURN_STARTED",
    message: `Turn ${state.turn} — ${state.initiative === "GUARDIAN" ? "Guardian" : "Shadow"} has initiative`,
    data: { turn: state.turn, initiative: state.initiative },
  });

  // Reveal one location on turns 1-3, in the independently randomized order.
  if (state.turn <= 3) {
    const laneIndex = state.revealOrder[state.turn - 1];
    const loc = state.lanes[laneIndex].location;
    if (!loc.revealed) {
      loc.revealed = true;
      loc.revealTurn = state.turn;
      loc.counters = { GUARDIAN: 0, SHADOW: 0 };
      loc.flags = {};
      const def = getLocationDefinition(loc.definitionId);
      pushEvent(state, events, {
        type: "LOCATION_REVEALED",
        message: `${def?.name ?? loc.definitionId} revealed at lane ${laneIndex + 1}`,
        data: { lane: laneIndex, definitionId: loc.definitionId },
      });
    }
  }

  // Prepare: Energy = turn number + explicit bonus; reset lock/plan state.
  for (const side of SIDES) {
    const player = state.players[side];
    const bonus = player.nextTurnBonusEnergy;
    player.nextTurnBonusEnergy = 0;
    player.energy = state.turn + bonus;
    player.locked = false;
    player.queue = [];
    player.pending = [];
    pushEvent(state, events, {
      type: "ENERGY_CHANGED",
      actor: side,
      after: player.energy,
      message: `${side === "GUARDIAN" ? "Guardian" : "Shadow"} Energy set to ${player.energy}${bonus > 0 ? ` (+${bonus} bonus)` : ""}`,
      data: { bonus },
    });
  }

  // Draw one card on turns 2-6.
  if (state.turn >= 2 && state.turn <= 6) {
    for (const side of SIDES) {
      drawCards(state, events, side, 1);
    }
  }

  state.phase = "PLAN";
  state.resolveTurn = state.initiative;
}

/* ------------------------------------------------------------------ */
/* Plan commit                                                         */
/* ------------------------------------------------------------------ */

function commitPlan(state: MatchState, events: GameEvent[], side: Side): string | null {
  const player = state.players[side];
  const queue = player.queue.slice();
  const validation = validatePlan(state, side, queue);
  if (!validation.ok) return validation.errors.join("; ");

  let energySpent = 0;
  const pending: PendingPlay[] = [];
  for (const play of queue) {
    const idx = player.hand.findIndex((h) => h.instanceId === play.cardInstanceId);
    if (idx < 0) return `Card not in hand: ${play.cardInstanceId}`;
    const handCard = player.hand[idx];
    if (!handCard) return `Card not in hand: ${play.cardInstanceId}`;
    const def = getCardDefinition(handCard.definitionId);
    if (!def) return `Unknown card definition: ${handCard.definitionId}`;
    energySpent += def.energy;
    pending.push({
      cardInstanceId: handCard.instanceId,
      definitionId: handCard.definitionId,
      lane: play.lane,
      owner: side,
    });
    player.hand.splice(idx, 1);
  }

  const beforeEnergy = player.energy;
  player.energy = Math.max(0, beforeEnergy - energySpent);
  player.queue = [];
  player.pending = pending;
  player.locked = true;

  pushEvent(state, events, {
    type: "ENERGY_CHANGED",
    actor: side,
    before: beforeEnergy,
    after: player.energy,
    message: `${side === "GUARDIAN" ? "Guardian" : "Shadow"} spent ${energySpent} Energy`,
  });
  pushEvent(state, events, {
    type: "PLAN_LOCKED",
    actor: side,
    message: `${side === "GUARDIAN" ? "Guardian" : "Shadow"} locked a plan of ${pending.length} card${pending.length === 1 ? "" : "s"}`,
    data: { count: pending.length },
  });

  if (state.players.GUARDIAN.locked && state.players.SHADOW.locked) {
    state.phase = "RESOLVE";
    state.resolveTurn = state.initiative;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Commands                                                            */
/* ------------------------------------------------------------------ */

export function applyCommand(state: MatchState, command: Command): CommandResult {
  const next = cloneState(state);
  const events: GameEvent[] = [];
  const fail = (error: string): CommandResult => ({ state, events: [], error });

  switch (command.type) {
    case "START_MATCH": {
      if (next.phase !== "REVEAL") return fail("Match has already started");
      beginTurn(next, events);
      return { state: next, events };
    }

    case "QUEUE_PLAY": {
      const player = next.players[command.side];
      if (next.phase !== "PLAN") return fail("Not in planning phase");
      if (player.locked) return fail("Plan is already locked");
      const candidate = [
        ...player.queue,
        { cardInstanceId: command.cardInstanceId, lane: command.lane },
      ];
      const validation = validatePlan(next, command.side, candidate);
      if (!validation.ok) return fail(validation.errors.join("; "));
      player.queue = candidate;
      pushEvent(next, events, {
        type: "PLAN_CHANGED",
        actor: command.side,
        privateTo: command.side,
        message: `Queued a play in lane ${command.lane + 1}`,
      });
      return { state: next, events };
    }

    case "REMOVE_PLAY": {
      const player = next.players[command.side];
      if (next.phase !== "PLAN") return fail("Not in planning phase");
      if (player.locked) return fail("Plan is already locked");
      const before = player.queue.length;
      player.queue = player.queue.filter((q) => q.cardInstanceId !== command.cardInstanceId);
      if (player.queue.length === before) return fail("Card is not in the plan");
      pushEvent(next, events, {
        type: "PLAN_CHANGED",
        actor: command.side,
        privateTo: command.side,
        message: "Removed a play from the plan",
      });
      return { state: next, events };
    }

    case "REORDER_PLAN": {
      const player = next.players[command.side];
      if (next.phase !== "PLAN") return fail("Not in planning phase");
      if (player.locked) return fail("Plan is already locked");
      if (!isPermutationOfQueue(player.queue, command.cardInstanceIds)) {
        return fail("Reorder must be a permutation of the current plan");
      }
      const byId = new Map(player.queue.map((q) => [q.cardInstanceId, q]));
      player.queue = command.cardInstanceIds.map((id) => byId.get(id) as { cardInstanceId: string; lane: LaneIndex });
      pushEvent(next, events, {
        type: "PLAN_CHANGED",
        actor: command.side,
        privateTo: command.side,
        message: "Reordered the plan",
      });
      return { state: next, events };
    }

    case "LOCK_PLAN": {
      if (next.phase !== "PLAN") return fail("Not in planning phase");
      if (next.players[command.side].locked) return fail("Plan is already locked");
      const err = commitPlan(next, events, command.side);
      if (err) return fail(err);
      return { state: next, events };
    }

    case "PASS": {
      if (next.phase !== "PLAN") return fail("Not in planning phase");
      if (next.players[command.side].locked) return fail("Plan is already locked");
      next.players[command.side].queue = [];
      const err = commitPlan(next, events, command.side);
      if (err) return fail(err);
      return { state: next, events };
    }

    case "CONCEDE": {
      if (next.phase === "FINISHED") return fail("Match is already finished");
      next.result = makeConcessionResult(next, command.side);
      next.phase = "FINISHED";
      pushEvent(next, events, {
        type: "MATCH_FINISHED",
        actor: command.side,
        message: `${command.side === "GUARDIAN" ? "Guardian" : "Shadow"} conceded`,
        data: { winner: next.result.winner, reason: "CONCESSION", concededBy: command.side },
      });
      return { state: next, events };
    }

    default: {
      const _never: never = command;
      void _never;
      return fail("Unknown command");
    }
  }
}

/* ------------------------------------------------------------------ */
/* Deployment                                                          */
/* ------------------------------------------------------------------ */

function deployPending(
  state: MatchState,
  events: GameEvent[],
  side: Side,
  play: PendingPlay,
): void {
  const laneIndex = play.lane;
  const laneState = state.lanes[laneIndex];
  const slot = firstFreeSlot(laneState, side);
  if (slot < 0) return;

  const def = getCardDefinition(play.definitionId);
  if (!def) return;

  const unit: CardInstance = {
    instanceId: play.cardInstanceId,
    definitionId: play.definitionId,
    owner: side,
    lane: laneIndex,
    slot,
    deploymentSequence: state.nextDeploymentSequence++,
    power: def.power,
    hp: def.hp,
    maxHp: def.hp,
    flags: {},
  };
  laneState.units[side][slot] = unit;
  state.playHistory.push({
    side,
    definitionId: def.id,
    lane: laneIndex,
    turn: state.turn,
  });

  pushEvent(state, events, {
    type: "CARD_DEPLOYED",
    actor: side,
    sourceId: unit.instanceId,
    message: `${def.name} deployed to lane ${laneIndex + 1}`,
    data: { definitionId: def.id, lane: laneIndex, slot },
  });

  // 1. Placement modifiers (before entry).
  applyPlacementModifiers(state, events, unit, laneIndex, side, def.energy);

  // 2. Entry ability.
  if (def.ability.trigger === "ON_DEPLOY") {
    pushEvent(state, events, {
      type: "ABILITY_TRIGGERED",
      actor: side,
      sourceId: unit.instanceId,
      message: abilityTriggerMessage(unit),
      data: { ability: def.ability.name, trigger: def.ability.trigger },
    });
    applyEffectList(state, events, { side, source: unit, lane: laneIndex }, def.ability.effects);
  }

  // 3. Origin location post-play trigger (even if the Echo moved).
  applyPostEntryPlayHook(state, events, unit, laneIndex, side, def.energy);
}

/* ------------------------------------------------------------------ */
/* End-of-turn character triggers + advance                            */
/* ------------------------------------------------------------------ */

function runCharacterEndOfTurn(state: MatchState, events: GameEvent[]): void {
  const ordered = allUnits(state).sort(
    (a, b) => a.deploymentSequence - b.deploymentSequence,
  );
  for (const candidate of ordered) {
    const found = findUnit(state, candidate.instanceId);
    if (!found) continue;
    const unit = found.unit;
    const def = getCardDef(unit);
    if (!def) continue;
    if (def.ability.trigger !== "END_OF_TURN") continue;
    pushEvent(state, events, {
      type: "ABILITY_TRIGGERED",
      actor: unit.owner,
      sourceId: unit.instanceId,
      message: abilityTriggerMessage(unit),
      data: { ability: def.ability.name, trigger: def.ability.trigger },
    });
    applyEffectList(
      state,
      events,
      { side: unit.owner, source: unit, lane: found.lane.lane },
      def.ability.effects,
    );
  }
}

function advanceTurn(state: MatchState, events: GameEvent[]): void {
  pushEvent(state, events, {
    type: "TURN_ENDED",
    message: `Turn ${state.turn} ended`,
    data: { turn: state.turn },
  });

  if (state.turn >= 6) {
    const result = resolveFinalScores(state);
    state.result = result;
    state.phase = "FINISHED";
    const scores = getLaneScores(state);
    pushEvent(state, events, {
      type: "SCORE_UPDATED",
      message: `Final scores — Guardian ${scores.GUARDIAN.join("/")}, Shadow ${scores.SHADOW.join("/")}`,
      data: { result },
    });
    pushEvent(state, events, {
      type: "MATCH_FINISHED",
      message:
        result.winner === "DRAW"
          ? "Match ended in a draw"
          : `${result.winner === "GUARDIAN" ? "Guardian" : "Shadow"} wins`,
      data: { winner: result.winner, reason: result.reason },
    });
    return;
  }

  state.turn += 1;
  state.initiative = otherSide(state.initiative);
  state.phase = "REVEAL";
  beginTurn(state, events);
}

/* ------------------------------------------------------------------ */
/* Resolution                                                          */
/* ------------------------------------------------------------------ */

export function resolveNext(state: MatchState): { state: MatchState; events: GameEvent[] } {
  if (state.phase !== "RESOLVE") {
    return { state, events: [] };
  }
  const next = cloneState(state);
  const events: GameEvent[] = [];

  // Pick whose pending play resolves next (alternating, initiative first).
  let side: Side | null = null;
  if (next.players[next.resolveTurn].pending.length > 0) {
    side = next.resolveTurn;
  } else {
    const other = otherSide(next.resolveTurn);
    if (next.players[other].pending.length > 0) side = other;
  }

  if (side === null) {
    // All plays resolved: end-of-turn character effects, then locations L→R.
    runCharacterEndOfTurn(next, events);
    runLocationEndOfTurn(next, events);
    advanceTurn(next, events);
    return { state: next, events };
  }

  const player = next.players[side];
  const play = player.pending.shift() as PendingPlay;
  deployPending(next, events, side, play);

  // Update resolver cursor: alternate to the other side if it still has plays.
  const other = otherSide(side);
  if (next.players[other].pending.length > 0) {
    next.resolveTurn = other;
  } else if (next.players[side].pending.length > 0) {
    next.resolveTurn = side;
  }

  return { state: next, events };
}

/** True when the match is over. */
export function isFinished(state: MatchState): boolean {
  return state.phase === "FINISHED";
}

export { availableSlots, addPower, unitLabel };
