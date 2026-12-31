import type {
  CardInstance,
  Command,
  CommandResult,
  GameEvent,
  LaneIndex,
  MatchState,
  PendingEntry,
  PendingPlay,
  Side,
} from "./types";
import {
  SIDES,
  addAttack,
  allUnits,
  availableSlots,
  cloneState,
  drawCards,
  findUnit,
  firstFreeSlot,
  getCardDef,
  otherSide,
  pushEvent,
  resolutionEvents,
  unitLabel,
  type PresentationOrigin,
} from "./helpers";
import { getCardDefinition, getLocationDefinition } from "../data/index";
import { newV3CombatState, printedDefinition, usesV3 } from "./v3Rules";
import { expireV3Turn } from "./v3Actions";
import { V3Resolution, type V3AbilityRegistry } from "./v3Combat";
import { V3_ABILITIES } from "./v3Abilities";
import { validatePlan, isPermutationOfQueue } from "./validator";
import { resolveFinalScores, makeConcessionResult, getLaneScores } from "./scoring";
import { activateAbility, triggerDamageReactions } from "./effects";
import { runAutomaticCombat } from "./combat";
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
  state.pendingEntries = [];
  state.combatResolved = false;
}

/* ------------------------------------------------------------------ */
/* Plan commit                                                         */
/* ------------------------------------------------------------------ */

function transferPlan(state: MatchState, events: GameEvent[], side: Side): string | null {
  const player = state.players[side];
  let energySpent = 0;
  const pending: PendingPlay[] = [];
  for (const play of player.queue) {
    const idx = player.hand.findIndex((h) => h.instanceId === play.cardInstanceId);
    if (idx < 0) return `Card not in hand: ${play.cardInstanceId}`;
    const handCard = player.hand[idx];
    if (!handCard) return `Card not in hand: ${play.cardInstanceId}`;
    const def = printedDefinition(state, handCard.definitionId, side);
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
  return null;
}

function commitPlan(state: MatchState, events: GameEvent[], side: Side): string | null {
  const player = state.players[side];
  const validation = validatePlan(state, side, player.queue);
  if (!validation.ok) return validation.errors.join("; ");

  if (usesV3(state)) {
    // A local lock freezes private intent. Both plans pay and transfer together.
    player.locked = true;
    pushEvent(state, events, {
      type: "PLAN_LOCKED", actor: side,
      message: `${side === "GUARDIAN" ? "Guardian" : "Shadow"} locked their plan`,
    });
    if (SIDES.some((faction) => !state.players[faction].locked)) return null;
    for (const faction of SIDES) {
      const error = transferPlan(state, events, faction);
      if (error) return error;
    }
    state.phase = "RESOLVE";
    state.resolveTurn = state.initiative;
    return null;
  }

  const error = transferPlan(state, events, side);
  if (error) return error;
  const count = player.pending.length;
  pushEvent(state, events, {
    type: "PLAN_LOCKED",
    actor: side,
    message: `${side === "GUARDIAN" ? "Guardian" : "Shadow"} locked a plan of ${count} card${count === 1 ? "" : "s"}`,
    data: { count },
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
/* Deployment (all placements first, entry abilities afterwards)       */
/* ------------------------------------------------------------------ */

/**
 * Combat V2 §4.3: place one committed card on the board. Releases its
 * reservation (`pending.shift()` happens in resolveNext before this call),
 * occupies the first free physical slot, assigns deployment sequence/turn,
 * applies placement modifiers, and queues its entry/post-play step.
 */
function placePending(
  state: MatchState,
  events: GameEvent[],
  side: Side,
  play: PendingPlay,
): PendingEntry | null {
  const laneIndex = play.lane;
  const laneState = state.lanes[laneIndex];
  const slot = firstFreeSlot(laneState, side);
  if (slot < 0) return null;

  const def = printedDefinition(state, play.definitionId, side);
  if (!def) return null;

  const unit: CardInstance = {
    instanceId: play.cardInstanceId,
    definitionId: play.definitionId,
    owner: side,
    lane: laneIndex,
    slot,
    deploymentSequence: state.nextDeploymentSequence++,
    deploymentTurn: state.turn,
    origin: "HAND",
    attack: def.attack,
    hp: def.hp,
    maxHp: def.hp,
    flags: {},
    ...("faction" in def && { variantId: def.id, combat: newV3CombatState() }),
  };
  laneState.units[side][slot] = unit;
  state.playHistory.push({
    side,
    definitionId: play.definitionId,
    lane: laneIndex,
    turn: state.turn,
  });

  pushEvent(state, events, {
    type: "CARD_DEPLOYED",
    actor: side,
    sourceId: unit.instanceId,
    message: `${unitLabel(unit)} deployed to lane ${laneIndex + 1}`,
    data: { definitionId: play.definitionId, lane: laneIndex, slot, turn: state.turn, origin: "HAND" },
    ...(unit.variantId && { v3: { sourceId: unit.instanceId, sourceVariantId: unit.variantId,
      sourceFaction: side, sourceLane: laneIndex } }),
  });

  // Placement modifiers apply immediately on placement, before entry abilities.
  applyPlacementModifiers(state, events, unit, laneIndex, side, def.energy);

  return {
    instanceId: unit.instanceId,
    definitionId: play.definitionId,
    owner: side,
    lane: laneIndex,
    printedEnergy: def.energy,
  };
}

/**
 * Combat V2 §4.4: resolve one placed character's entry ability (if still
 * living, using then-current board state), then its original-lane post-play
 * trigger (counts even if it moved or was destroyed).
 */
function runPendingEntry(
  state: MatchState,
  events: GameEvent[],
  entry: PendingEntry,
  v3?: V3Resolution,
): void {
  const found = findUnit(state, entry.instanceId);
  if (v3) {
    if (found) v3.runAbility("ON_DEPLOY", found.unit);
  } else {
    const def = getCardDefinition(entry.definitionId);
    if (!def) return;
    if (found && def.ability.trigger === "ON_DEPLOY") {
      activateAbility(state, events, { side: entry.owner, source: found.unit, lane: found.lane.lane }, def.ability);
    }
  }

  applyPostEntryPlayHook(
    state,
    events,
    entry.instanceId,
    entry.lane,
    entry.owner,
    entry.printedEnergy,
  );
}

/* ------------------------------------------------------------------ */
/* End-of-turn character triggers + advance                            */
/* ------------------------------------------------------------------ */

function runCharacterEndOfTurn(state: MatchState, events: GameEvent[], v3?: V3Resolution): void {
  const ordered = allUnits(state).sort(
    (a, b) => a.deploymentSequence - b.deploymentSequence,
  );
  for (const candidate of ordered) {
    const found = findUnit(state, candidate.instanceId);
    if (!found) continue;
    const unit = found.unit;
    if (v3) {
      v3.runAbility("END_OF_TURN", unit);
      continue;
    }
    const def = getCardDef(unit);
    if (!def) continue;
    if (def.ability.trigger !== "END_OF_TURN") continue;
    activateAbility(state, events, { side: unit.owner, source: unit, lane: found.lane.lane }, def.ability);
  }
}

function advanceTurn(state: MatchState, events: GameEvent[]): void {
  const v3 = usesV3(state);
  if (v3) expireV3Turn(state, events);
  pushEvent(state, events, {
    type: "TURN_ENDED",
    message: `Turn ${state.turn} ended`,
    data: { turn: state.turn },
  });

  if (state.turn >= 6) {
    const result = resolveFinalScores(state);
    state.result = result;
    state.phase = "FINISHED";
    pushEvent(state, events, {
      type: "SCORE_UPDATED",
      message: `Final scores — Guardian ${result.lanes.map((lane) => lane.guardianScore).join("/")}, Shadow ${result.lanes.map((lane) => lane.shadowScore).join("/")}`,
      data: { result },
    });
    pushEvent(state, events, {
      type: "MATCH_FINISHED",
      message:
        result.winner === "DRAW"
          ? "Match ended in a draw"
          : `${result.winner === "GUARDIAN" ? "Guardian" : "Shadow"} wins${result.locationPointsTiebreak ? " on total location points" : ""}`,
      data: { winner: result.winner, reason: result.reason },
    });
    return;
  }

  if (!v3) for (const unit of allUnits(state)) unit.attack = getCardDef(unit)?.attack ?? 0;
  state.turn += 1;
  state.initiative = otherSide(state.initiative);
  state.phase = "REVEAL";
  beginTurn(state, events);
}

/* ------------------------------------------------------------------ */
/* Resolution                                                          */
/* ------------------------------------------------------------------ */

export function resolveNext(
  state: MatchState,
  observe?: (state: MatchState, event: GameEvent, origin?: PresentationOrigin) => void,
  v3Abilities: V3AbilityRegistry = V3_ABILITIES,
): { state: MatchState; events: GameEvent[] } {
  if (state.phase !== "RESOLVE") {
    return { state, events: [] };
  }
  const next = cloneState(state);
  const events = resolutionEvents(observe);
  const v3 = usesV3(next) ? new V3Resolution(next, events, v3Abilities) : undefined;

  const placementsRemain =
    next.players.GUARDIAN.pending.length > 0 || next.players.SHADOW.pending.length > 0;

  if (!placementsRemain) {
    // Combat V2 §4.4: process successful placements in deployment-sequence
    // order (already the order of pendingEntries), one entry step per call.
    if (next.pendingEntries.length > 0) {
      const entry = next.pendingEntries.shift() as PendingEntry;
      runPendingEntry(next, events, entry, v3);
      return { state: next, events };
    }

    // Combat V2 §4.5: automatic combat after all entry/post-play effects and
    // reactions, before end-of-turn effects.
    if (!next.combatResolved) {
      next.combatResolved = true;
      if (v3) v3.basicCombat();
      else triggerDamageReactions(next, events, runAutomaticCombat(next, events));
      return { state: next, events };
    }

    // End-of-turn character effects, then locations L→R, then advance.
    runCharacterEndOfTurn(next, events, v3);
    runLocationEndOfTurn(next, events, v3);
    if (next.turn < 6) {
      const scores = getLaneScores(next);
      pushEvent(next, events, {
        type: "SCORE_UPDATED",
        message: `Lane HP — Guardian ${scores.GUARDIAN.join("/")}, Shadow ${scores.SHADOW.join("/")}`,
        data: { scores },
      });
    }
    advanceTurn(next, events);
    return { state: next, events };
  }

  // Combat V2 §4.3: place committed cards alternating initiative side first;
  // once a queue is exhausted, the remaining queue's order continues.
  let side: Side | null = null;
  if (next.players[next.resolveTurn].pending.length > 0) {
    side = next.resolveTurn;
  } else {
    const other = otherSide(next.resolveTurn);
    if (next.players[other].pending.length > 0) side = other;
  }
  if (side === null) return { state: next, events };

  const player = next.players[side];
  const play = player.pending.shift() as PendingPlay;
  const entry = placePending(next, events, side, play);
  if (entry) next.pendingEntries.push(entry);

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

export { availableSlots, addAttack, unitLabel };
