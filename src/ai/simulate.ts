import type { MatchState, Side, GameEvent } from "../engine/types";
import { createMatch, getPlayerView } from "../engine/gameState";
import { applyCommand, resolveNext } from "../engine/gameEngine";
import { practiceStarter } from "../services/practiceRules";
import { chooseRandomPlan } from "./randomBot";
import { chooseNormalPlan } from "./normalBot";

export type BotPolicy = "random" | "normal" | "legacy";

export interface BotRng {
  GUARDIAN: number;
  SHADOW: number;
}

export function initialBotRng(seed: number): BotRng {
  const base = (seed ^ 0x9e3779b9) >>> 0;
  return {
    GUARDIAN: (base + 0x1234567) >>> 0,
    SHADOW: (base + 0x89abcdef) >>> 0,
  };
}

export interface TurnOutcome {
  state: MatchState;
  events: GameEvent[];
  botRng: BotRng;
  error?: string;
}

export function choosePlan(
  state: MatchState,
  side: Side,
  policy: BotPolicy,
  rngState: number,
): { plays: ReturnType<typeof chooseRandomPlan>["plays"]; rngState: number } {
  const view = getPlayerView(state, side);
  return policy === "random" ? chooseRandomPlan(view, rngState) :
    chooseNormalPlan(view, rngState, undefined, undefined, policy === "legacy" ? "legacy" : "strategic");
}

/** Queue and lock a bot's chosen plan through the shared command validator. */
export function lockBotPlan(
  state: MatchState,
  side: Side,
  policy: BotPolicy,
  rngState: number,
  onDecision?: (milliseconds: number) => void,
): TurnOutcome {
  const events: GameEvent[] = [];
  let s = state;
  const started = onDecision ? performance.now() : 0;
  const chosen = choosePlan(s, side, policy, rngState);
  onDecision?.(performance.now() - started);
  for (const play of chosen.plays) {
    const res = applyCommand(s, {
      type: "QUEUE_PLAY",
      side,
      cardInstanceId: play.cardInstanceId,
      lane: play.lane,
    });
    if (res.error) {
      return { state: s, events, botRng: { GUARDIAN: 0, SHADOW: 0 }, error: res.error };
    }
    s = res.state;
    events.push(...res.events);
  }
  const lock = applyCommand(s, { type: "LOCK_PLAN", side });
  if (lock.error) {
    return { state: s, events, botRng: { GUARDIAN: 0, SHADOW: 0 }, error: lock.error };
  }
  s = lock.state;
  events.push(...lock.events);
  return {
    state: s,
    events,
    botRng: {
      GUARDIAN: side === "GUARDIAN" ? chosen.rngState : rngState,
      SHADOW: side === "SHADOW" ? chosen.rngState : rngState,
    },
  };
}

/** Run one full turn: both bots plan/lock, then resolve all plays and end-of-turn. */
export function runBotTurn(
  state: MatchState,
  guardianPolicy: BotPolicy,
  shadowPolicy: BotPolicy,
  botRng: BotRng,
): TurnOutcome {
  const events: GameEvent[] = [];
  let s = state;
  const rng = { ...botRng };

  // GUARDIAN plans & locks (its own view only).
  {
    const plan = choosePlan(s, "GUARDIAN", guardianPolicy, rng.GUARDIAN);
    rng.GUARDIAN = plan.rngState;
    for (const play of plan.plays) {
      const res = applyCommand(s, {
        type: "QUEUE_PLAY",
        side: "GUARDIAN",
        cardInstanceId: play.cardInstanceId,
        lane: play.lane,
      });
      if (res.error) return { state: s, events, botRng: rng, error: `GUARDIAN plan: ${res.error}` };
      s = res.state;
      events.push(...res.events);
    }
    const lock = applyCommand(s, { type: "LOCK_PLAN", side: "GUARDIAN" });
    if (lock.error) return { state: s, events, botRng: rng, error: `GUARDIAN lock: ${lock.error}` };
    s = lock.state;
    events.push(...lock.events);
  }

  // SHADOW plans & locks (its own view only).
  {
    const plan = choosePlan(s, "SHADOW", shadowPolicy, rng.SHADOW);
    rng.SHADOW = plan.rngState;
    for (const play of plan.plays) {
      const res = applyCommand(s, {
        type: "QUEUE_PLAY",
        side: "SHADOW",
        cardInstanceId: play.cardInstanceId,
        lane: play.lane,
      });
      if (res.error) return { state: s, events, botRng: rng, error: `SHADOW plan: ${res.error}` };
      s = res.state;
      events.push(...res.events);
    }
    const lock = applyCommand(s, { type: "LOCK_PLAN", side: "SHADOW" });
    if (lock.error) return { state: s, events, botRng: rng, error: `SHADOW lock: ${lock.error}` };
    s = lock.state;
    events.push(...lock.events);
  }

  // Resolve all pending plays and end-of-turn.
  let guard = 0;
  while (s.phase === "RESOLVE") {
    const res = resolveNext(s);
    s = res.state;
    events.push(...res.events);
    guard++;
    if (guard > 500) return { state: s, events, botRng: rng, error: "resolution loop guard" };
  }

  return { state: s, events, botRng: rng };
}

export interface SimMatchOptions {
  rules?: "V3";
  guardianPolicy?: BotPolicy;
  shadowPolicy?: BotPolicy;
  guardianDeck?: string[];
  shadowDeck?: string[];
  locationIds?: [string, string, string];
  maxTurns?: number;
}

export interface SimMatchResult {
  seed: number;
  finalState: MatchState;
  events: GameEvent[];
  error?: string;
  turnsPlayed: number;
}

/** Run a complete deterministic bot-vs-bot match from a seed. */
export function simulateMatch(seed: number, opts: SimMatchOptions = {}): SimMatchResult {
  let state = createMatch(
    {
      rules: opts.rules,
      guardianDeck: opts.guardianDeck ?? [...practiceStarter("GUARDIAN", opts.rules)],
      shadowDeck: opts.shadowDeck ?? [...practiceStarter("SHADOW", opts.rules)],
      locationIds: opts.locationIds,
    },
    seed,
  );
  const events: GameEvent[] = [];
  const start = applyCommand(state, { type: "START_MATCH" });
  if (start.error) {
    return { seed, finalState: state, events, error: start.error, turnsPlayed: 0 };
  }
  state = start.state;
  events.push(...start.events);
  let rng = initialBotRng(seed);
  let turns = 0;
  const maxTurns = opts.maxTurns ?? 6;
  while (state.phase !== "FINISHED" && turns < maxTurns + 1) {
    const outcome = runBotTurn(
      state,
      opts.guardianPolicy ?? "random",
      opts.shadowPolicy ?? "random",
      rng,
    );
    events.push(...outcome.events);
    state = outcome.state;
    rng = outcome.botRng;
    turns++;
    if (outcome.error) {
      return { seed, finalState: state, events, error: outcome.error, turnsPlayed: turns };
    }
  }
  return { seed, finalState: state, events, turnsPlayed: turns };
}
