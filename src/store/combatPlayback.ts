import { resolveNext } from "../engine/gameEngine";
import { getPlayerView, toPublicUnit } from "../engine/gameState";
import type { GameEvent, LaneIndex, MatchState, PlayerView, PublicUnit, Side } from "../engine/types";
import type { PlaybackSpeed } from "../services/preferences";
import { combatLogContext, type CombatLogContext } from "./combatLogContext";
import { findUnit } from "../engine/helpers";
import { usesV3 } from "../engine/v3Rules";
import { basicCombatFrames, isBasicCombatEvent, type BasicCombatBeat, type BasicCombatSample } from "./basicCombatPresentation";
import {
  abilityImpact, immuneTargets, isMajorAbility, SPOTLIGHT_REVEAL_MS, SPOTLIGHT_RETURN_MS, type AbilityFocus, type SpotlightFrame,
} from "./abilityPresentation";

export const SPEED_FACTOR: Record<PlaybackSpeed, number> = { slow: 0.5, normal: 1, fast: 2, instant: 0 };

const NORMAL_LANE_BEATS = { pools: 190, strike: 120, impact: 270, destruction: 175, scores: 105 };
const NORMAL_BEATS: Readonly<Record<string, number>> = {
  Deployment: 210, Abilities: 175, Destruction: 170, Damage: 220, Impact: 260,
  Healing: 265, Protection: 210, "Max HP": 200, "Attack modifier": 140,
  Summoning: 210, Movement: 270, Reveal: 190, "Location scores": 105,
  Preparation: 105, Reactivation: 290, Cleanup: 55,
};

export interface CombatFrame {
  view: PlayerView;
  events: GameEvent[];
  ghosts: PublicUnit[];
  duration: number;
  kind: string;
  basicSpent: boolean;
  abilityId?: number;
  spotlight?: SpotlightFrame;
  abilityWithoutChange?: boolean;
  cinematicDuration?: number;
  basic?: BasicCombatBeat;
  /** Lane beats can reorder display events. Commit their log together in canonical order. */
  logThrough?: number | null;
  controlChanges?: LaneIndex[];
}

export function usesCompactCombatPlayback(frame: CombatFrame | null | undefined, speed: PlaybackSpeed, reduced: boolean) {
  return !reduced && (speed === "normal" || speed === "fast") && frame?.view.rules === "V3";
}

export function frameDelay(frame: CombatFrame | null | undefined, speed: PlaybackSpeed, reduced: boolean, cinematic: boolean): number {
  const factor = SPEED_FACTOR[speed];
  if (!factor) return 0;
  const compact = { pools: 320, strike: 0, impact: 280, destruction: 160, scores: 260 };
  const duration = reduced
    ? (frame?.basic ? compact[frame.basic.stage] : Math.min(frame?.duration ?? 30, 140))
    : (cinematic ? frame?.cinematicDuration : undefined) ?? frame?.duration ?? 30;
  // This is a display budget only. Keep the original engine frames and server
  // presentation deadline for older clients and the longer playback modes.
  if (frame && usesCompactCombatPlayback(frame, speed, reduced)) {
    if (cinematic && frame.spotlight?.stage === "reveal") return Math.min(duration, 460) / factor;
    if (frame.abilityWithoutChange) return Math.min(duration, 75) / factor;
    const limit = frame.basic ? NORMAL_LANE_BEATS[frame.basic.stage] : NORMAL_BEATS[frame.kind];
    return Math.min(duration, limit ?? duration) / factor;
  }
  return duration / factor;
}

function presentationKind(event: GameEvent): string {
  switch (event.type) {
    case "CARD_DEPLOYED": return "Deployment";
    case "ATTACK_POOL": return "Basic combat";
    case "ABILITY_TRIGGERED":
    case "LOCATION_TRIGGERED": return "Abilities";
    case "CHARACTER_REMOVED": return "Destruction";
    case "DAMAGE_PREVENTED": return "Protection";
    case "DAMAGE_RESOLVED": return immuneTargets(event).length ? "Protection" : "";
    case "SHIELD_CHANGED":
    case "WARD_CHANGED": return event.data?.action === "applied" ? "Protection"
      : event.data?.action === "expired" ? "Cleanup" : "";
    case "REACTIVATED": return "Reactivation";
    case "HP_CHANGED": return event.data?.reason === "heal" ? "Healing"
      : event.data?.reason === "max-hp" ? "Max HP" : "Damage";
    case "POWER_CHANGED": return event.data?.reason === "expiry" ? "Cleanup" : "Attack modifier";
    case "TOKEN_SUMMONED": return "Summoning";
    case "CHARACTER_MOVED": return "Movement";
    case "LOCATION_REVEALED": return "Reveal";
    case "SCORE_UPDATED": return "Location scores";
    case "CARD_DRAWN":
    case "ENERGY_CHANGED": return "Preparation";
    default: return "";
  }
}

const DURATION: Record<string, number> = {
  Deployment: 400, "Basic combat": 420, Abilities: 520,
  Destruction: 350, Protection: 480, Damage: 500, Healing: 800,
  "Max HP": 400, "Attack modifier": 380, Summoning: 430, Movement: 470,
  Reveal: 280, "Location scores": 250, Preparation: 240,
  Reactivation: 550, Impact: 510, Cleanup: 110,
};

export function resolveTurnPlayback(initial: MatchState, side: Side, animate: boolean) {
  let state = initial;
  const events: GameEvent[] = [];
  const frames: CombatFrame[] = [];
  const logContexts = new Map<number, CombatLogContext>();
  const abilities = new Map<number, AbilityFocus>();
  const bonuses = new Map<string, number>();
  let basicSpent = false;
  while (state.phase === "RESOLVE") {
    const basicSamples: BasicCombatSample[] = [];
    let basicBatchId: number | undefined;
    const flushBasic = () => {
      if (!basicSamples.length) return;
      frames.push(...basicCombatFrames(basicSamples, getPlayerView(state, side)));
      basicSamples.length = 0;
      basicSpent = true;
    };
    const result = resolveNext(state, (at, event, origin) => {
      const parent = origin?.activation === undefined ? undefined : abilities.get(origin.activation);
      if (event.privateTo && event.privateTo !== side) {
        if (!animate || event.type !== "CARD_DRAWN") return;
        if (!usesV3(at)) {
          if (parent) parent.impacts.push({ eventId: event.id, effect: "draw", amount: 1, targets: [], actor: event.actor });
          return;
        }
        // The opponent's draw count is visible. Never copy private card metadata into a frame.
        event = { type: "CARD_DRAWN", id: event.id, turn: event.turn, actor: event.actor, message: "Opponent drew a card" };
      }
      if (event.sourceId || event.targetIds?.length || event.data?.lane !== undefined) {
        logContexts.set(event.id, combatLogContext(at, event));
      }
      if (!animate) return;
      if (event.type === "ATTACK_POOL") basicBatchId = event.v3?.batchId;
      const basic = isBasicCombatEvent(event) || (basicBatchId !== undefined && event.v3?.batchId === basicBatchId &&
        (event.type === "WARD_CHANGED" || event.type === "SHIELD_CHANGED"));
      if (!basic && event.type !== "DAMAGE_DEALT") flushBasic();
      const activation = event.type === "ABILITY_TRIGGERED" && event.data?.trigger !== "COMBAT";
      const source = activation && event.sourceId ? findUnit(at, event.sourceId)?.unit : undefined;
      if (source) abilities.set(event.id, {
        id: event.id, source: toPublicUnit(source), reaction: event.data?.trigger === "ON_DAMAGE_SURVIVED", impacts: [],
      });
      const impact = parent ? abilityImpact(event, origin?.copiedFrom) : undefined;
      if (impact) parent?.impacts.push(impact);
      if (event.type === "TURN_ENDED") bonuses.clear();
      const v3 = usesV3(at);
      const batchId = event.v3?.batchId;
      const kind = v3 && !basic && batchId !== undefined &&
        (event.type === "DAMAGE_PREVENTED" || (event.type === "HP_CHANGED" && (event.after ?? 0) < (event.before ?? 0)) ||
         immuneTargets(event).length) ? "Impact" : presentationKind(event);
      if (!kind && !basic) return;
      const abilityId = activation ? event.id : origin?.activation;

      if (event.type === "POWER_CHANGED" && event.data?.reason === "combat-bonus") {
        const id = event.targetIds?.[0];
        if (id && event.after !== undefined) bonuses.set(id, event.after);
      }
      if (at.combatResolved && !basic &&
          kind !== "Attack modifier" && event.data?.trigger !== "COMBAT") basicSpent = true;

      const view = getPlayerView(at, side);
      view.phase = "RESOLVE";
      for (const lane of view.lanes) {
        for (const unit of [...lane.units.GUARDIAN, ...lane.units.SHADOW]) {
          if (unit && bonuses.has(unit.instanceId)) unit.attack = bonuses.get(unit.instanceId)!;
        }
      }
      const removed = event.type === "CHARACTER_REMOVED" ? at.removed.at(-1) : undefined;
      const ghost = removed ? toPublicUnit(removed) : undefined;
      if (basic) {
        basicSamples.push({ event, view, ghost });
        return;
      }
      const prev = frames.at(-1);
      const sameBatch = batchId !== undefined && prev?.events[0]?.v3?.batchId === batchId;
      const repeatedTarget = event.targetIds?.some((id) =>
        prev?.events.some((e) => e.targetIds?.includes(id)));
      const reactivationBonus = kind === "Reactivation" && repeatedTarget &&
        prev?.events.at(-1)?.data?.reason === "reactivation bonus";
      if (prev && prev.abilityId === abilityId && !activation && (reactivationBonus ||
        (prev.kind === kind && (kind !== "Impact" || sameBatch) && (!repeatedTarget || (kind === "Impact" && sameBatch))))) {
        prev.view = view;
        prev.events.push(event);
        if (ghost) prev.ghosts.push(ghost);
        prev.basicSpent = basicSpent;
        if (reactivationBonus) {
          prev.kind = kind;
          prev.duration = DURATION[kind]!;
        }
      } else {
        const duration = v3 && kind === "Abilities" ? 340 : DURATION[kind]!;
        frames.push({ view, events: [event], duration, kind, ghosts: ghost ? [ghost] : [], basicSpent, abilityId });
      }
    });
    flushBasic();
    state = result.state;
    events.push(...result.events);
    if (state.combatResolved) {
      bonuses.clear();
      basicSpent = true;
    }
  }
  let previous = animate ? getPlayerView(initial, side) : null;
  for (let index = 0; index < frames.length; index++) {
    const frame = frames[index]!;
    if (previous) {
      const changes = frame.view.lanes.filter(({ lane, scores }) => {
        const initialScore = previous!.lanes[lane].scores;
        return Math.sign(initialScore.GUARDIAN - initialScore.SHADOW) !== Math.sign(scores.GUARDIAN - scores.SHADOW);
      }).map(({ lane }) => lane);
      if (changes.length) frame.controlChanges = changes;
    }
    previous = frame.view;
    const focus = frame.abilityId === undefined ? undefined : abilities.get(frame.abilityId);
    if (!focus) continue;
    const reveal = frame.events[0]?.id === focus.id;
    if (focus.impacts.length === 0) {
      if (reveal) frame.abilityWithoutChange = true;
      continue;
    }
    if (!isMajorAbility(focus)) continue;
    // A nested reaction can interrupt a parent. Keep its later effects in
    // chronological order, and only enlarge each activating Echo once.
    if (!reveal && frames[index - 1]?.spotlight?.focus !== focus) continue;
    const exit = frames[index + 1]?.abilityId !== focus.id;
    frame.spotlight = {
      focus, stage: reveal ? "reveal" : "effect",
      impacts: reveal ? focus.impacts : focus.impacts.filter((impact) => frame.events.some((event) => event.id === impact.eventId)),
      exit,
    };
    const duration = focus.source.combat ? (reveal ? 620 : frame.duration)
      : (reveal ? SPOTLIGHT_REVEAL_MS : Math.max(520, frame.duration));
    frame.cinematicDuration = duration +
      (exit ? SPOTLIGHT_RETURN_MS : 0);
  }
  return { state, events, frames, logContexts };
}
