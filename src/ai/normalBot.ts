import { CONTENT_VERSION, RULE_VERSION, getCardDefinition } from "../data/index";
import { V3_CHARACTERS, getV3CardDefinition } from "../data/combatV3";
import { applyCommand, resolveNext } from "../engine/gameEngine";
import { laneHpTotal, otherSide } from "../engine/helpers";
import type { GameEvent, HandCard, MatchState, PlannedPlay, PlayerState, PlayerView, Side, V3CardDefinition } from "../engine/types";
import { validatePlan } from "../engine/validator";
import { V3_RULE_VERSION } from "../engine/v3Rules";
import type { BotPlan } from "./randomBot";

const LANES = [0, 1, 2] as const;
const BEAM_WIDTH = 3;
const MAX_EVALUATIONS = 100;

function visiblePosition(view: PlayerView): MatchState {
  const player = (side: Side): PlayerState => ({
    side,
    hand: side === view.side ? view.hand : [],
    energy: side === view.side ? view.energy[side] : 0,
    // Count possible draws without providing any future card identities.
    deck: side === view.side ? Array<string>(view.deckCount[side]).fill("") : [],
    queue: [], pending: [], locked: false, nextTurnBonusEnergy: 0,
  });
  const lane = (index: (typeof LANES)[number]): MatchState["lanes"][number] => ({
    lane: index,
    units: view.lanes[index].units,
    location: {
      ...view.lanes[index].location,
      definitionId: view.lanes[index].location.definitionId ?? "",
    },
  });
  const units = view.lanes.flatMap((l) => [...l.units.GUARDIAN, ...l.units.SHADOW]);
  return {
    seed: 0, rngState: 0, contentVersion: CONTENT_VERSION, ruleVersion: view.rules === "V3" ? V3_RULE_VERSION : RULE_VERSION,
    turn: view.turn, phase: "PLAN", initiative: view.initiative,
    players: { GUARDIAN: player("GUARDIAN"), SHADOW: player("SHADOW") },
    lanes: [lane(0), lane(1), lane(2)],
    // No future reveal order or identities are available to the projection.
    revealOrder: [0, 1, 2],
    removed: [], playHistory: view.playHistory,
    nextDeploymentSequence: 1 + Math.max(0, ...units.map((u) => u?.deploymentSequence ?? 0)),
    nextInstanceSeq: 1000, nextEventId: 1, resolveTurn: view.initiative,
    pendingEntries: [], combatResolved: false, result: null,
  };
}

interface Response {
  hand: HandCard[];
  queue: PlannedPlay[];
}

const MAX_RESOLUTION_STEPS = 32;

function simulate(position: MatchState, side: Side, plays: PlannedPlay[], response?: Response) {
  const enemy = otherSide(side);
  const locked = applyCommand({
    ...position,
    players: {
      ...position.players,
      [side]: { ...position.players[side], queue: plays },
      [enemy]: { ...position.players[enemy], ...response, locked: true },
    },
  }, { type: "LOCK_PLAN", side });
  let state = locked.state;
  const events: GameEvent[] = [];
  for (let i = 0; state.phase === "RESOLVE" && i < MAX_RESOLUTION_STEPS; i++) {
    const step = resolveNext(state);
    state = step.state;
    events.push(...step.events);
  }
  return !locked.error && state.phase !== "RESOLVE" ? { state, events } : null;
}

interface EvaluationDetails {
  control?: number;
  outcome?: number;
  durability?: number;
  protectedByLane?: number[];
  tempo?: number;
}

function evaluate(position: MatchState, side: Side, plays: PlannedPlay[], response?: Response,
  strategic = false, details?: EvaluationDetails): number {
  const resolved = simulate(position, side, plays, response);
  if (!resolved) return -Infinity;
  const { state, events } = resolved;
  const enemy = otherSide(side);
  const draws = events.filter((event) =>
    event.type === "CARD_DRAWN" && event.actor === side && event.turn === position.turn,
  ).length;
  const finalTurn = position.turn === 6;
  const margins = LANES.map((lane) =>
    laneHpTotal(state, side, lane) - laneHpTotal(state, enemy, lane)
  );
  const control = margins.reduce((sum, margin) => sum + Math.sign(margin), 0);
  // Small leads are fragile under an unknown opposing deployment. Discount
  // them smoothly and value the second-best margin more than running up one lane.
  const uncertainty = 2 + position.turn;
  const security = margins.map((m) => m / (Math.abs(m) + uncertainty)).sort((a, b) => b - a);
  const durability = margins.reduce((sum, m) => sum + m, 0);
  const destroyed = state.removed.reduce((sum, unit) => sum + (unit.owner === enemy ? 1 : -1), 0);
  if (details) {
    details.control = control;
    details.outcome = Math.sign(control);
    details.durability = durability;
    const hp = new Map(position.lanes.flatMap((lane) => lane.units[side].flatMap((unit) =>
      unit ? [[unit.instanceId, unit.hp] as const] : [])));
    details.protectedByLane = [0, 0, 0];
    details.tempo = 0;
    for (const event of events) {
      const lane = event.v3?.targetLane;
      if (lane !== undefined && event.actor === side && event.data?.action === "applied") {
        const amount = event.type === "SHIELD_CHANGED" ? hp.get(event.targetIds?.[0] ?? "") ?? 1
          : event.type === "WARD_CHANGED" ? (event.after ?? 0) - (event.before ?? 0) : 0;
        details.protectedByLane[lane]! += amount;
      }
      if (event.v3?.sourceFaction === side || event.actor === side) {
        if (event.type === "REACTIVATED" || event.type === "CHARACTER_MOVED" || event.type === "TOKEN_SUMMONED") details.tempo++;
        if (event.type === "POWER_CHANGED" && event.v3?.targetFaction === enemy && event.data?.reason !== "expiry") {
          details.tempo += Math.max(0, (event.before ?? 0) - (event.after ?? 0)) * 0.5;
        }
      }
    }
  }
  if (position.ruleVersion === V3_RULE_VERSION) {
    const leadValue = 8 * security[0]! + 13 * security[1]! + 3 * security[2]!;
    if (finalTurn) return strategic ? 1000 * Math.sign(control) + 4 * control + leadValue / 4 : 45 * control + leadValue;

    const future = (6 - position.turn) / 5;
    const space = state.lanes.reduce((value, lane) => {
      const occupied = lane.units[side].filter(Boolean).length;
      const margin = margins[lane.lane]!;
      return value - (occupied >= 3 ? (occupied - 2) * (margin > 3 ? 1 : 0.5) : 0)
        - (margin > 5 ? (margin - 5) * 0.12 : 0);
    }, 0);
    const sustained = state.lanes.flatMap((lane) => [...lane.units[side], ...lane.units[enemy]])
      .reduce((value, unit) => {
        if (!unit?.definitionId) return value;
        const ability = getV3CardDefinition(unit.definitionId, unit.owner)?.ability;
        const remaining = ability?.usageLimit && ability.usageLimit.maxPerMatch -
          (unit.combat?.abilityUses[ability.id] ?? 0);
        if (!ability || (remaining !== undefined && remaining <= 0)) return value;
        const recurring = ability.timings.includes("END_OF_TURN");
        const reaction = ability.timings.includes("ON_DAMAGE_SURVIVED") && !unit.combat?.oncePerMatchFlags[ability.id];
        return value + (unit.owner === side ? 1 : -1) * (recurring ? 0.75 : reaction ? 0.35 : 0);
      }, 0);
    return 1.4 * control + leadValue + 0.1 * durability + 0.45 * destroyed
      + future * (space + sustained + 0.8 * draws) - (0.18 + 0.12 * future) * plays.length
      + 0.55 * Math.max(0, state.players[side].energy - state.turn);
  }
  return (finalTurn ? 2.5 : 0.8) * control
    + 6 * security[0]! + 11 * security[1]! + 3 * security[2]!
    + 0.28 * durability + 0.45 * destroyed + (finalTurn ? 0 : 0.3 * draws)
    + (finalTurn ? 0 : 0.55 * Math.max(0, state.players[side].energy - state.turn))
    - plays.length * 0.12;
}

export const V3_SEARCH_BUDGET = { singles: 36, combinations: 16, finalists: 5, responses: 3 } as const;

export interface SearchMetrics {
  simulations: number;
}

interface ScoredPlan {
  plays: PlannedPlay[];
  score: number;
}

export interface V3PlanAudit {
  inspectCardId: string;
  report: (trace: {
    finalists: ScoredPlan[];
    inspected: Array<ScoredPlan & { passRank: number; shortlisted: boolean }>;
    chosenScore: number;
    responses: number;
  }) => void;
  search?: (trace: StrategicTrace) => void;
}

interface StrategicTrace {
  legal: Array<ScoredPlan & { shortlist?: string; pruning?: string; details: EvaluationDetails }>;
  responses: Response[];
  finals: Array<ScoredPlan & { outcomes: Array<{ score: number; detail: EvaluationDetails }> }>;
  selected: PlannedPlay[];
  budget: typeof STRATEGIC_BUDGET;
}

export type V3Policy = "legacy" | "strategic";
export const STRATEGIC_BUDGET = { singles: 36, combinations: 13, finalists: 6, responses: 3 } as const;

function strategicResponses(view: PlayerView, position: MatchState): Response[] {
  const opponent = otherSide(view.side);
  const energy = position.players[opponent].energy;
  const available = view.handCount[opponent];
  if (!available || energy < 1) return [];
  const played = new Set(view.playHistory.filter(({ side }) => side === opponent).map(({ definitionId }) => definitionId));
  const pool = V3_CHARACTERS.filter((def) => def.faction === opponent && def.energy <= energy && !played.has(def.identityId));
  const open = LANES.filter((lane) => view.lanes[lane].units[opponent].includes(null));
  const pressure = (card: V3CardDefinition, index: typeof LANES[number]) => {
    const lane = view.lanes[index];
    const friendly = lane.scores[view.side];
    const margin = friendly - lane.scores[opponent];
    const damage = lane.location.definitionId === "TE-L09" ? 0 : Math.min(friendly, card.attack);
    return (card.hp + damage * 1.15) * (1 + 2 / (4 + Math.abs(margin))) -
      Math.max(0, margin - card.hp - damage) * 0.4 - Math.max(0, -margin - 4) * 0.35;
  };
  const ranked = open.map((lane) => ({ lane,
    cards: [...pool].sort((a, b) => pressure(b, lane) - pressure(a, lane)).slice(0, 6),
    cheap: [...pool].filter(({ energy: cost }) => cost <= energy - 1)
      .sort((a, b) => pressure(b, lane) / b.energy ** 0.55 - pressure(a, lane) / a.energy ** 0.55).slice(0, 6),
  })).filter(({ cards }) => cards.length).sort((a, b) => pressure(b.cards[0]!, b.lane) - pressure(a.cards[0]!, a.lane));
  const response = (chosen: Array<{ lane: typeof LANES[number]; card: V3CardDefinition }>): Response => ({
    hand: chosen.map(({ card }, index) => ({ instanceId: `hypothetical-${index}`, definitionId: card.identityId })),
    queue: chosen.map(({ lane }, index) => ({ cardInstanceId: `hypothetical-${index}`, lane })),
  });
  let spread: { cards: Parameters<typeof response>[0]; score: number } | undefined;
  if (available >= 2) for (const left of ranked) for (const right of ranked) {
    if (left.lane >= right.lane) continue;
    for (const a of left.cheap) for (const b of right.cheap) {
      if (a.identityId === b.identityId || a.energy + b.energy > energy) continue;
      const score = pressure(a, left.lane) + pressure(b, right.lane);
      if (!spread || score > spread.score) spread = { score, cards: [{ lane: left.lane, card: a }, { lane: right.lane, card: b }] };
    }
  }
  const singles = ranked.slice(0, spread ? 2 : 3).map(({ lane, cards }) => response([{ lane, card: cards[0]! }]));
  return spread ? [...singles, response(spread.cards)] : singles;
}

type Candidate = ScoredPlan & { details: EvaluationDetails; shortlist?: string; pruning?: string };

function chooseStrategicPlan(view: PlayerView, position: MatchState, metrics?: SearchMetrics, audit?: V3PlanAudit): PlannedPlay[] {
  const side = view.side;
  const enemy = otherSide(side);
  position.players[enemy].energy = view.energy[enemy];
  const measure = (plays: PlannedPlay[], response?: Response, details?: EvaluationDetails, diagnostic = false) => {
    if (!diagnostic && metrics) metrics.simulations++;
    return evaluate(position, side, plays, response, true, details);
  };
  const responses = strategicResponses(view, position);
  const threats = LANES.map((lane) => Math.max(0, ...responses.map((reply) => reply.queue
    .filter((play) => play.lane === lane).reduce((sum, play) => {
      const id = reply.hand.find((card) => card.instanceId === play.cardInstanceId)?.definitionId;
      return sum + (id ? getV3CardDefinition(id, enemy)?.attack ?? 0 : 0);
    }, 0))));
  const make = (plays: PlannedPlay[]): Candidate => {
    const details: EvaluationDetails = {};
    const score = measure(plays, undefined, details);
    return { plays, score, details };
  };
  const defensive = ({ details }: Candidate) => (details.protectedByLane ?? []).reduce((sum, hp, lane) => {
    if (view.lanes[lane]?.location.definitionId === "TE-L09") return sum;
    const margin = view.lanes[lane]!.scores[side] - view.lanes[lane]!.scores[enemy];
    return sum + Math.min(hp, threats[lane]!) * (1 + Math.max(0, 1 - Math.abs(margin) / 8));
  }, 0);
  const pass = make([]);
  const singles: Candidate[] = [];
  const hand = [...new Map(view.hand.map((card) => [card.definitionId, card])).values()];
  for (const card of hand) for (const lane of LANES) {
    const plays = [{ cardInstanceId: card.instanceId, lane }];
    if (singles.length < STRATEGIC_BUDGET.singles && validatePlan(position, side, plays).ok) singles.push(make(plays));
  }
  const ranked = [...singles].sort((a, b) => b.score - a.score);
  const defense = [...singles].sort((a, b) => defensive(b) - defensive(a) || b.score - a.score);
  let beam = [...new Set([...ranked.slice(0, 2), ...LANES.map((lane) => ranked.find(({ plays }) => plays[0]?.lane === lane)),
    defense.find((candidate) => defensive(candidate) > 0)].filter((candidate): candidate is Candidate => !!candidate))];
  const combos: Candidate[] = [];
  const seen = new Set<string>();
  let remaining = STRATEGIC_BUDGET.combinations;
  for (let depth = 2; remaining && beam.length; depth++) {
    const expanded: Candidate[] = [];
    const limit = Math.min(remaining, depth === 2 ? 9 : remaining);
    outer: for (const option of ranked) for (const prior of beam) {
      const play = option.plays[0]!;
      const plans = [[...prior.plays, play]];
      if (depth === 2 && prior.plays[0]?.lane === play.lane) plans.push([play, ...prior.plays]);
      for (const plays of plans) {
        const key = plays.map(({ cardInstanceId, lane }) => `${cardInstanceId}:${lane}`).join("/");
        if (seen.has(key) || !validatePlan(position, side, plays).ok) continue;
        seen.add(key);
        expanded.push(make(plays));
        remaining--;
        if (expanded.length >= limit) break outer;
      }
    }
    combos.push(...expanded);
    beam = expanded.sort((a, b) => b.score - a.score).slice(0, BEAM_WIDTH);
  }
  const legal = [...singles, ...combos].sort((a, b) => b.score - a.score);
  const finalists = [pass];
  pass.shortlist = "pass";
  const pick = (reason: string, predicate: (plan: Candidate) => boolean, value: (plan: Candidate) => number = (p) => p.score) => {
    const best = legal.filter((plan) => !plan.shortlist && predicate(plan)).sort((a, b) => value(b) - value(a))[0];
    if (best) {
      best.shortlist = reason;
      finalists.push(best);
    }
  };
  pick("control", () => true);
  pick("under fire", (p) => defensive(p) > 0, (p) => defensive(p) + p.score * 0.002);
  pick("split pressure", (p) => new Set(p.plays.map(({ lane }) => lane)).size >= 2);
  pick("concentrated option", (p) => p.plays.length === 1 && hand.some((card) => card.instanceId === p.plays[0]?.cardInstanceId &&
    (getV3CardDefinition(card.definitionId, side)?.energy ?? 0) >= 5));
  pick("activity or control", () => true, (p) => p.score + (p.details.tempo ?? 0));
  while (finalists.length < STRATEGIC_BUDGET.finalists && legal.some((p) => !p.shortlist)) pick("control", () => true);
  const robust = (candidate: Candidate, diagnostic = false) => {
    const outcomes = responses.map((response) => {
      const detail: EvaluationDetails = {};
      return { score: measure(candidate.plays, response, audit?.search ? detail : undefined, diagnostic), detail };
    });
    if (!outcomes.length) return { score: candidate.score, outcomes };
    const mean = outcomes.reduce((sum, result) => sum + result.score, 0) / outcomes.length;
    return { score: 0.28 * candidate.score + 0.60 * mean + 0.12 * Math.min(...outcomes.map(({ score }) => score)), outcomes };
  };
  const finals = finalists.map((candidate) => ({ plays: candidate.plays, ...robust(candidate) }));
  const best = finals.reduce((a, b) => b.score > a.score ? b : a);
  if (audit) {
    audit.report({ finalists: finals, chosenScore: best.score, responses: responses.length,
      inspected: legal.flatMap((candidate, rank) => candidate.plays.length === 1 &&
        candidate.plays[0]?.cardInstanceId === audit.inspectCardId ? [{
          plays: candidate.plays, score: finals.find(({ plays }) => plays === candidate.plays)?.score ?? robust(candidate, true).score,
          passRank: rank + 1, shortlisted: !!candidate.shortlist,
        }] : []) });
    audit.search?.({ legal: legal.map((candidate) =>
      ({ ...candidate, pruning: candidate.shortlist ? undefined : "lower priority within bounded shortlist" })),
      responses, finals, selected: best.plays, budget: STRATEGIC_BUDGET });
  }
  return best.plays;
}

function publicResponses(view: PlayerView, position: MatchState): Response[] {
  const side = otherSide(view.side);
  if (!view.handCount[side] || position.players[side].energy <= 0) return [];
  const shown = new Set(view.playHistory.filter((play) => play.side === side).map((play) => play.definitionId));
  const affordable = V3_CHARACTERS.filter((card) =>
    card.faction === side && card.energy <= position.players[side].energy && !shown.has(card.identityId));
  return LANES.flatMap((lane) => {
    const formation = view.lanes[lane];
    if (formation.units[side].every(Boolean)) return [];
    const warded = formation.location.definitionId === "TE-L09";
    const friendlyHp = formation.scores[view.side];
    const value = (card: (typeof affordable)[number]) =>
      card.hp + Math.min(friendlyHp, card.attack) * (warded ? 0 : 1.25) - card.energy * 0.12;
    const threat = [...affordable].sort((a, b) => value(b) - value(a))[0];
    if (!threat) return [];
    const cardInstanceId = "hypothetical-opponent";
    return [{ hand: [{ instanceId: cardInstanceId, definitionId: threat.identityId }],
      queue: [{ cardInstanceId, lane }] }];
  }).slice(0, V3_SEARCH_BUDGET.responses);
}

function chooseV3Plan(view: PlayerView, position: MatchState, metrics?: SearchMetrics, audit?: V3PlanAudit): PlannedPlay[] {
  const side = view.side;
  const enemy = otherSide(side);
  position.players[enemy].energy = view.energy[enemy];
  const candidates: ScoredPlan[] = [];
  const measure = (plays: PlannedPlay[], response?: Response) => {
    if (metrics) metrics.simulations++;
    return evaluate(position, side, plays, response);
  };
  const pass = { plays: [] as PlannedPlay[], score: measure([]) };
  const distinctCards = new Map(view.hand.map((card) => [card.definitionId, card]));
  const placements = [...distinctCards.values()].flatMap((card) =>
    LANES.map((lane) => ({ cardInstanceId: card.instanceId, lane })));
  for (const option of placements) {
    if (candidates.length === V3_SEARCH_BUDGET.singles) break;
    const plays = [option];
    if (validatePlan(position, side, plays).ok) candidates.push({ plays, score: measure(plays) });
  }
  candidates.sort((a, b) => b.score - a.score);
  const ordered = candidates.map(({ plays }) => plays[0]!);
  const seen = new Set<string>();
  let beam = candidates.slice(0, BEAM_WIDTH);
  let remaining = V3_SEARCH_BUDGET.combinations;
  for (let depth = 2; beam.length && remaining > 0; depth++) {
    const expanded: typeof beam = [];
    // Leave simulations for longer plans even when many two-card orders are legal.
    const budget = Math.min(remaining, depth === 2 ? 10 : remaining);
    outer: for (const option of ordered) for (const prior of beam) {
      const appended = [...prior.plays, option];
      // With both cards in one location, their entry order can change targeting and survival.
      const alternatives = depth === 2 && prior.plays[0]?.lane === option.lane
        ? [appended, [option, ...prior.plays]] : [appended];
      for (const plays of alternatives) {
        const key = plays.map(({ cardInstanceId, lane }) => `${cardInstanceId}:${lane}`).join("/");
        if (seen.has(key) || !validatePlan(position, side, plays).ok) continue;
        seen.add(key);
        expanded.push({ plays, score: measure(plays) });
        remaining--;
        if (expanded.length >= budget) break outer;
      }
    }
    candidates.push(...expanded);
    beam = expanded.sort((a, b) => b.score - a.score).slice(0, BEAM_WIDTH);
  }

  const responses = publicResponses(view, position);
  const finalists = candidates.sort((a, b) => b.score - a.score).slice(0, V3_SEARCH_BUDGET.finalists - 1);
  let best = pass;
  const resilientScore = (candidate: ScoredPlan, diagnostic = false) => {
    if (!responses.length) return candidate.score;
    const outcomes = responses.map((response) => diagnostic
      ? evaluate(position, side, candidate.plays, response) : measure(candidate.plays, response));
    const mean = outcomes.reduce((sum, score) => sum + score, 0) / outcomes.length;
    return 0.55 * candidate.score + 0.3 * mean + 0.15 * Math.min(...outcomes);
  };
  let bestScore = resilientScore(pass);
  const finalistScores = audit ? [{ plays: pass.plays, score: bestScore }] : undefined;
  for (const candidate of finalists) {
    const score = resilientScore(candidate);
    finalistScores?.push({ plays: candidate.plays, score });
    if (score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  if (audit) {
    const inspected = candidates.flatMap((candidate, rank) => {
      if (candidate.plays.length !== 1 || candidate.plays[0]?.cardInstanceId !== audit.inspectCardId) return [];
      return [{ plays: candidate.plays, score: resilientScore(candidate, true),
        passRank: rank + 1, shortlisted: rank < finalists.length }];
    });
    audit.report({ finalists: finalistScores!, inspected, chosenScore: bestScore, responses: responses.length });
  }
  return best.plays;
}

/** Bounded ordered search from redacted information, using the actual turn resolver. */
export function chooseNormalPlan(view: PlayerView, rngState = 0, metrics?: SearchMetrics, audit?: V3PlanAudit,
  policy: V3Policy = "strategic"): BotPlan {
  if (view.phase !== "PLAN" || view.locked[view.side]) return { plays: [], rngState };
  const position = visiblePosition(view);
  if (view.rules === "V3") return { plays: policy === "legacy"
    ? chooseV3Plan(view, position, metrics, audit) : chooseStrategicPlan(view, position, metrics, audit), rngState };
  const options = view.hand.flatMap((card) => {
    const cost = getCardDefinition(card.definitionId)?.energy ?? Infinity;
    return cost > view.energy[view.side] ? [] : LANES.map((lane) => ({
      cardInstanceId: card.instanceId, lane,
    }));
  });
  let best = { plays: [] as PlannedPlay[], score: evaluate(position, view.side, []) };
  let beam = [best];
  let remaining = MAX_EVALUATIONS;
  for (let depth = 0; depth < view.hand.length && beam.length && remaining > 0; depth++) {
    const expanded: typeof beam = [];
    for (const candidate of beam) {
      for (const option of options) {
        const plays = [...candidate.plays, option];
        if (!validatePlan(position, view.side, plays).ok) continue;
        const score = evaluate(position, view.side, plays);
        expanded.push({ plays, score });
        if (score > best.score) best = { plays, score };
        if (--remaining === 0) break;
      }
      if (remaining === 0) break;
    }
    beam = expanded.sort((a, b) => b.score - a.score).slice(0, BEAM_WIDTH);
  }
  return { plays: best.plays, rngState };
}
