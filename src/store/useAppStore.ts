import { create } from "zustand";
import type {
  CommandResult,
  GameEvent,
  LaneIndex,
  MatchState,
  PlayerView,
  Side,
} from "../engine/types";
import { createMatch, getEventsForSide, getPlayerView } from "../engine/gameState";
import { applyCommand, resolveNext } from "../engine/gameEngine";
import { otherSide } from "../engine/helpers";
import { chooseNormalPlan } from "../ai/normalBot";
import { initialBotRng } from "../ai/simulate";
import { STARTER_DECK, getCardDefinition } from "../data/index";
import { isValidDeck } from "../data/validate";
import {
  DEFAULT_PREFERENCES,
  defaultDecks,
  loadDecks,
  loadPreferences,
  saveDeck,
  savePreferences,
} from "../services/preferences";
import type { Decks, Preferences } from "../services/preferences";

export type Screen = "home" | "deck" | "battle" | "howto" | "results";

export interface LogEntry {
  id: number;
  turn: number;
  type: GameEvent["type"];
  message: string;
  actor?: Side;
  privateTo?: Side;
  targetIds?: string[];
}

export type InspectorTarget =
  | { kind: "card"; definitionId: string }
  | { kind: "unit"; instanceId: string }
  | { kind: "location"; lane: LaneIndex };

/** Own queued/committed plays with their definition IDs (private to the human). */
export interface OwnPlanItem {
  cardInstanceId: string;
  lane: LaneIndex;
  definitionId: string;
}

export const PLAN_TIME_MS = 25_000;
const STEP_DELAY_MS = 700;

/* ------------------------------------------------------------------ */
/* Module-level UI-only scheduling state (never part of the engine)    */
/* ------------------------------------------------------------------ */

let resolveTimer: ReturnType<typeof setTimeout> | null = null;
let matchCounter = 0;

function clearResolveTimer(): void {
  if (resolveTimer !== null) {
    clearTimeout(resolveTimer);
    resolveTimer = null;
  }
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function forcedSeedFromUrl(): number | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = new URLSearchParams(window.location.search).get("seed");
    if (raw === null) return null;
    const n = Number(raw);
    return Number.isFinite(n) ? Math.trunc(n) >>> 0 : null;
  } catch {
    return null;
  }
}

function pickSeed(): number {
  const forced = forcedSeedFromUrl();
  const n = matchCounter++;
  if (forced !== null) return (forced + n) >>> 0;
  return ((Date.now() & 0xffffffff) ^ Math.imul(n + 1, 0x9e3779b9)) >>> 0;
}

/* ------------------------------------------------------------------ */
/* Store types                                                         */
/* ------------------------------------------------------------------ */

export interface AppState {
  screen: Screen;
  prefs: Preferences;
  decks: Decks;

  /* Match state (ephemeral; never persisted to storage). */
  matchSeed: number | null;
  rawState: MatchState | null;
  view: PlayerView | null;
  botRng: number;
  log: LogEntry[];
  recentIds: string[];

  /* Redacted/derived projections for the UI (the raw state stays internal). */
  ownPlan: OwnPlanItem[];
  hasActiveMatch: boolean;
  matchTurn: number | null;

  /* UI-only state. */
  selectedCardId: string | null;
  hoverLane: LaneIndex | null;
  inspector: InspectorTarget | null;
  errorMessage: string | null;
  timerDeadline: number | null;
  timerRemainingMs: number;
  confirmConcede: boolean;

  /* Navigation and preferences. */
  goTo: (screen: Screen) => void;
  setFaction: (side: Side) => void;
  setTimerEnabled: (enabled: boolean) => void;
  setMirrorDeck: (enabled: boolean) => void;

  /* Deck builder (edits the deck for the currently selected faction). */
  addCardToDeck: (definitionId: string) => void;
  removeCardFromDeck: (definitionId: string) => void;
  resetDeckToStarter: () => void;
  clearDeck: () => void;

  /* Match lifecycle. */
  startMatch: () => void;
  rematch: () => void;

  /* Planning actions (all go through the engine command validator). */
  selectCard: (instanceId: string | null) => void;
  setHoverLane: (lane: LaneIndex | null) => void;
  queuePlay: (lane: LaneIndex) => void;
  removePlay: (instanceId: string) => void;
  reorderPlan: (instanceId: string, direction: -1 | 1) => void;
  clearPlan: () => void;
  lockPlan: () => void;
  passTurn: () => void;
  concede: () => void;
  setConfirmConcede: (value: boolean) => void;

  /* Resolution playback and timer. */
  skipResolution: () => void;
  tickTimer: () => void;
  _resolveStep: () => void;

  /* Inspector and feedback. */
  inspect: (target: InspectorTarget | null) => void;
  dismissError: () => void;
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function toLogEntries(events: readonly GameEvent[], humanSide: Side): LogEntry[] {
  return getEventsForSide(events, humanSide)
    .filter((e) => e.type !== "PLAN_CHANGED")
    .map((e) => ({
      id: e.id,
      turn: e.turn,
      type: e.type,
      message: e.message,
      actor: e.actor,
      privateTo: e.privateTo,
      targetIds: e.targetIds,
    }));
}

function deriveFromEngine(
  state: MatchState,
  humanSide: Side,
): Pick<AppState, "view" | "ownPlan" | "hasActiveMatch" | "matchTurn"> {
  const player = state.players[humanSide];
  const ownPlan: OwnPlanItem[] = player.locked
    ? player.pending.map((p) => ({
        cardInstanceId: p.cardInstanceId,
        lane: p.lane,
        definitionId: p.definitionId,
      }))
    : player.queue.flatMap((q) => {
        const handCard = player.hand.find((h) => h.instanceId === q.cardInstanceId);
        return handCard
          ? [{ cardInstanceId: q.cardInstanceId, lane: q.lane, definitionId: handCard.definitionId }]
          : [];
      });
  return {
    view: getPlayerView(state, humanSide),
    ownPlan,
    hasActiveMatch: state.phase !== "FINISHED",
    matchTurn: state.phase === "FINISHED" ? null : state.turn,
  };
}

function collectRecentIds(events: readonly GameEvent[]): string[] {
  const ids = new Set<string>();
  for (const e of events) {
    if (e.sourceId) ids.add(e.sourceId);
    for (const id of e.targetIds ?? []) ids.add(id);
  }
  return [...ids];
}

function clearPlanningTimerState(): void {
  if (useAppStore.getState().timerDeadline !== null) {
    useAppStore.setState({ timerDeadline: null, timerRemainingMs: 0 });
  }
}

function beginPlanningTimer(): void {
  const { prefs, rawState } = useAppStore.getState();
  if (
    !rawState ||
    rawState.phase !== "PLAN" ||
    !prefs.timerEnabled ||
    rawState.players[prefs.faction].locked
  ) {
    clearPlanningTimerState();
    return;
  }
  useAppStore.setState({
    timerDeadline: Date.now() + PLAN_TIME_MS,
    timerRemainingMs: PLAN_TIME_MS,
  });
}

function scheduleResolve(): void {
  clearResolveTimer();
  const st = useAppStore.getState();
  if (!st.rawState || st.rawState.phase !== "RESOLVE") return;
  const delay = prefersReducedMotion() ? 0 : STEP_DELAY_MS;
  resolveTimer = setTimeout(() => {
    resolveTimer = null;
    useAppStore.getState()._resolveStep();
  }, delay);
}

/**
 * Push an engine result into the store: refresh the redacted view and log,
 * then either schedule the next resolution step, arm the planning timer, or
 * move to the results screen.
 */
function commitEngineResult(
  state: MatchState,
  events: readonly GameEvent[],
  botRng?: number,
): void {
  const st = useAppStore.getState();
  const humanSide = st.prefs.faction;
  const entries = toLogEntries(events, humanSide);
  const next: Partial<AppState> = {
    rawState: state,
    ...deriveFromEngine(state, humanSide),
    recentIds: collectRecentIds(events),
    log: entries.length > 0 ? [...st.log, ...entries] : st.log,
  };
  if (botRng !== undefined) next.botRng = botRng;

  if (state.phase === "FINISHED") {
    next.screen = "results";
    next.selectedCardId = null;
    next.hoverLane = null;
    next.confirmConcede = false;
    next.timerDeadline = null;
    next.timerRemainingMs = 0;
    clearResolveTimer();
  }
  useAppStore.setState(next);

  if (state.phase === "RESOLVE") {
    scheduleResolve();
  } else if (state.phase === "PLAN") {
    beginPlanningTimer();
  }
}

/** Commit the human's plan/pass, then let the Normal bot plan from its own redacted view. */
function finishHumanCommit(res: CommandResult): void {
  const st = useAppStore.getState();
  if (res.error) {
    useAppStore.setState({ errorMessage: res.error });
    return;
  }
  const humanSide = st.prefs.faction;
  const botSide = otherSide(humanSide);
  let s = res.state;
  const events: GameEvent[] = [...res.events];
  let rng = st.botRng;

  if (s.phase === "PLAN" && !s.players[botSide].locked) {
    const botView = getPlayerView(s, botSide);
    const plan = chooseNormalPlan(botView, rng);
    rng = plan.rngState;
    for (const play of plan.plays) {
      const queued = applyCommand(s, {
        type: "QUEUE_PLAY",
        side: botSide,
        cardInstanceId: play.cardInstanceId,
        lane: play.lane,
      });
      if (queued.error) {
        useAppStore.setState({ errorMessage: `Opponent plan error: ${queued.error}` });
        break;
      }
      s = queued.state;
      events.push(...queued.events);
    }
    if (s.phase === "PLAN" && !s.players[botSide].locked) {
      const locked = applyCommand(s, { type: "LOCK_PLAN", side: botSide });
      if (locked.error) {
        useAppStore.setState({ errorMessage: `Opponent lock error: ${locked.error}` });
      } else {
        s = locked.state;
        events.push(...locked.events);
      }
    }
  }

  useAppStore.setState({ selectedCardId: null, hoverLane: null, errorMessage: null });
  commitEngineResult(s, events, rng);
}

/* ------------------------------------------------------------------ */
/* Store                                                               */
/* ------------------------------------------------------------------ */

const initialPrefs = loadPreferences();
const initialDecks = loadDecks();

export const useAppStore = create<AppState>((set, get) => ({
  screen: "home",
  prefs: initialPrefs ?? { ...DEFAULT_PREFERENCES },
  decks: initialDecks ?? defaultDecks(),

  matchSeed: null,
  rawState: null,
  view: null,
  botRng: 0,
  log: [],
  recentIds: [],
  ownPlan: [],
  hasActiveMatch: false,
  matchTurn: null,

  selectedCardId: null,
  hoverLane: null,
  inspector: null,
  errorMessage: null,
  timerDeadline: null,
  timerRemainingMs: 0,
  confirmConcede: false,

  goTo: (screen) => {
    const st = get();
    if (screen === "battle") {
      if (!st.hasActiveMatch) {
        get().startMatch();
        return;
      }
      set({ screen: "battle", errorMessage: null, confirmConcede: false });
      if (st.rawState?.phase === "RESOLVE") scheduleResolve();
      return;
    }
    if (screen === "results" && !st.view?.result) {
      set({ screen: "home" });
      return;
    }
    set({ screen, errorMessage: null, confirmConcede: false });
  },

  setFaction: (side) => {
    const st = get();
    // Faction is fixed while a match is in progress.
    if (st.hasActiveMatch) return;
    if (st.prefs.faction === side) return;
    const prefs = { ...st.prefs, faction: side };
    savePreferences(prefs);
    set({ prefs, inspector: null, selectedCardId: null, hoverLane: null });
  },

  setTimerEnabled: (enabled) => {
    const st = get();
    const prefs = { ...st.prefs, timerEnabled: enabled };
    savePreferences(prefs);
    set({ prefs });
    if (enabled) beginPlanningTimer();
    else clearPlanningTimerState();
  },

  setMirrorDeck: (enabled) => {
    const st = get();
    const prefs = { ...st.prefs, mirrorDeck: enabled };
    savePreferences(prefs);
    set({ prefs });
  },

  addCardToDeck: (definitionId) => {
    const st = get();
    const side = st.prefs.faction;
    const deck = st.decks[side];
    if (!getCardDefinition(definitionId)) return;
    if (deck.includes(definitionId) || deck.length >= 12) return;
    const next = [...deck, definitionId];
    set({ decks: { ...st.decks, [side]: next } });
    saveDeck(side, next);
  },

  removeCardFromDeck: (definitionId) => {
    const st = get();
    const side = st.prefs.faction;
    const deck = st.decks[side];
    if (!deck.includes(definitionId)) return;
    const next = deck.filter((id) => id !== definitionId);
    set({ decks: { ...st.decks, [side]: next } });
    // Only valid 12-card decks are persisted; the draft stays in memory.
    saveDeck(side, next);
  },

  resetDeckToStarter: () => {
    const st = get();
    const side = st.prefs.faction;
    const next = [...STARTER_DECK];
    set({ decks: { ...st.decks, [side]: next } });
    saveDeck(side, next);
  },

  clearDeck: () => {
    const st = get();
    const side = st.prefs.faction;
    set({ decks: { ...st.decks, [side]: [] } });
  },

  startMatch: () => {
    clearResolveTimer();
    const st = get();
    const humanSide = st.prefs.faction;
    const botSide = otherSide(humanSide);
    const humanDeck = st.decks[humanSide];
    if (!isValidDeck(humanDeck)) {
      set({
        errorMessage:
          "Your deck needs exactly 12 distinct Echoes. Open the Deck Builder to fix it.",
      });
      return;
    }
    const botDeck =
      st.prefs.mirrorDeck && isValidDeck(humanDeck)
        ? [...humanDeck]
        : [...STARTER_DECK];
    const seed = pickSeed();
    let state: MatchState;
    try {
      state = createMatch(
        {
          guardianDeck: humanSide === "GUARDIAN" ? [...humanDeck] : botDeck,
          shadowDeck: humanSide === "SHADOW" ? [...humanDeck] : botDeck,
        },
        seed,
      );
    } catch (err) {
      set({
        errorMessage: err instanceof Error ? err.message : "Could not start the match.",
      });
      return;
    }
    const started = applyCommand(state, { type: "START_MATCH" });
    if (started.error) {
      set({ errorMessage: started.error });
      return;
    }
    const rng = initialBotRng(seed)[botSide];
    set({
      screen: "battle",
      matchSeed: seed,
      rawState: started.state,
      ...deriveFromEngine(started.state, humanSide),
      botRng: rng,
      log: toLogEntries(started.events, humanSide),
      recentIds: [],
      selectedCardId: null,
      hoverLane: null,
      inspector: null,
      errorMessage: null,
      timerDeadline: null,
      timerRemainingMs: 0,
      confirmConcede: false,
    });
    beginPlanningTimer();
  },

  rematch: () => {
    get().startMatch();
  },

  selectCard: (instanceId) => {
    const st = get();
    if (!st.view || !st.rawState) return;
    const humanSide = st.prefs.faction;
    if (st.rawState.phase !== "PLAN" || st.rawState.players[humanSide].locked) return;
    if (instanceId === null || st.selectedCardId === instanceId) {
      set({ selectedCardId: null, hoverLane: null });
      return;
    }
    const handCard = st.view.hand.find((h) => h.instanceId === instanceId);
    if (!handCard) return;
    set({
      selectedCardId: instanceId,
      hoverLane: null,
      errorMessage: null,
      inspector: { kind: "card", definitionId: handCard.definitionId },
    });
  },

  setHoverLane: (lane) => {
    if (get().hoverLane !== lane) set({ hoverLane: lane });
  },

  queuePlay: (lane) => {
    const st = get();
    const s = st.rawState;
    if (!s || !st.view) return;
    const humanSide = st.prefs.faction;
    if (s.phase !== "PLAN" || s.players[humanSide].locked) return;
    if (!st.selectedCardId) {
      set({ errorMessage: "Select a card from your hand first." });
      return;
    }
    const res = applyCommand(s, {
      type: "QUEUE_PLAY",
      side: humanSide,
      cardInstanceId: st.selectedCardId,
      lane,
    });
    if (res.error) {
      set({ errorMessage: res.error });
      return;
    }
    set({
      rawState: res.state,
      ...deriveFromEngine(res.state, humanSide),
      selectedCardId: null,
      hoverLane: null,
      errorMessage: null,
    });
  },

  removePlay: (instanceId) => {
    const st = get();
    const s = st.rawState;
    if (!s) return;
    const humanSide = st.prefs.faction;
    const res = applyCommand(s, {
      type: "REMOVE_PLAY",
      side: humanSide,
      cardInstanceId: instanceId,
    });
    if (res.error) {
      set({ errorMessage: res.error });
      return;
    }
    set({
      rawState: res.state,
      ...deriveFromEngine(res.state, humanSide),
      errorMessage: null,
    });
  },

  reorderPlan: (instanceId, direction) => {
    const st = get();
    const s = st.rawState;
    if (!s || !st.view) return;
    const humanSide = st.prefs.faction;
    if (s.phase !== "PLAN" || s.players[humanSide].locked) return;
    const ids = st.view.ownQueue.map((q) => q.cardInstanceId);
    const idx = ids.indexOf(instanceId);
    const swapIdx = idx + direction;
    if (idx < 0 || swapIdx < 0 || swapIdx >= ids.length) return;
    const a = ids[idx] as string;
    const b = ids[swapIdx] as string;
    ids[idx] = b;
    ids[swapIdx] = a;
    const res = applyCommand(s, {
      type: "REORDER_PLAN",
      side: humanSide,
      cardInstanceIds: ids,
    });
    if (res.error) {
      set({ errorMessage: res.error });
      return;
    }
    set({
      rawState: res.state,
      ...deriveFromEngine(res.state, humanSide),
      errorMessage: null,
    });
  },

  clearPlan: () => {
    const st = get();
    const s0 = st.rawState;
    if (!s0 || !st.view) return;
    const humanSide = st.prefs.faction;
    if (s0.phase !== "PLAN" || s0.players[humanSide].locked) return;
    let s = s0;
    for (const item of st.view.ownQueue) {
      const res = applyCommand(s, {
        type: "REMOVE_PLAY",
        side: humanSide,
        cardInstanceId: item.cardInstanceId,
      });
      if (!res.error) s = res.state;
    }
    set({
      rawState: s,
      ...deriveFromEngine(s, humanSide),
      errorMessage: null,
    });
  },

  lockPlan: () => {
    const st = get();
    const s = st.rawState;
    if (!s || s.phase !== "PLAN") return;
    const humanSide = st.prefs.faction;
    if (s.players[humanSide].locked) return;
    clearPlanningTimerState();
    const res = applyCommand(s, { type: "LOCK_PLAN", side: humanSide });
    finishHumanCommit(res);
  },

  passTurn: () => {
    const st = get();
    const s = st.rawState;
    if (!s || s.phase !== "PLAN") return;
    const humanSide = st.prefs.faction;
    if (s.players[humanSide].locked) return;
    clearPlanningTimerState();
    const res = applyCommand(s, { type: "PASS", side: humanSide });
    finishHumanCommit(res);
  },

  concede: () => {
    const st = get();
    const s = st.rawState;
    if (!s || s.phase === "FINISHED") return;
    clearPlanningTimerState();
    clearResolveTimer();
    const res = applyCommand(s, { type: "CONCEDE", side: st.prefs.faction });
    if (res.error) {
      set({ errorMessage: res.error, confirmConcede: false });
      return;
    }
    commitEngineResult(res.state, res.events);
  },

  setConfirmConcede: (value) => set({ confirmConcede: value }),

  skipResolution: () => {
    clearResolveTimer();
    const st = get();
    let s = st.rawState;
    if (!s || s.phase !== "RESOLVE") return;
    const events: GameEvent[] = [];
    let guard = 0;
    while (s.phase === "RESOLVE" && guard < 600) {
      const res = resolveNext(s);
      s = res.state;
      events.push(...res.events);
      guard++;
    }
    commitEngineResult(s, events);
  },

  tickTimer: () => {
    const st = get();
    if (st.timerDeadline === null) return;
    const remaining = st.timerDeadline - Date.now();
    if (remaining > 0) {
      set({ timerRemainingMs: remaining });
      return;
    }
    // Timeout: commit the latest valid queue, or pass if the queue is empty.
    set({ timerDeadline: null, timerRemainingMs: 0 });
    const s = get().rawState;
    const humanSide = get().prefs.faction;
    if (!s || s.phase !== "PLAN" || s.players[humanSide].locked) return;
    if (s.players[humanSide].queue.length === 0) get().passTurn();
    else get().lockPlan();
  },

  _resolveStep: () => {
    clearResolveTimer();
    const st = get();
    const s = st.rawState;
    if (!s || s.phase !== "RESOLVE") return;
    const res = resolveNext(s);
    commitEngineResult(res.state, res.events);
  },

  inspect: (target) => set({ inspector: target }),
  dismissError: () => set({ errorMessage: null }),
}));

/** Test-only helper to reset module-level scheduling between tests. */
export function resetUiSchedulingForTests(): void {
  clearResolveTimer();
  matchCounter = 0;
}
