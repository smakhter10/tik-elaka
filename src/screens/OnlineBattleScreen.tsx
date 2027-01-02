import { useText } from "../i18n/useText";
import { useCallback, useEffect, useRef, useState } from "react";
import { gameAudio } from "../audio/AudioManager";
import { playUiSound } from "../audio/gameAudioBinding";
import { combatSounds } from "../audio/audioRouting";
import { otherSide } from "../engine/helpers";
import { getLaneLegality, planCost, type PlanEntry } from "../engine/planning";
import type { LaneIndex, PlayerView } from "../engine/types";
import { onlineRequest, OnlineRequestError } from "../multiplayer/client";
import { createCommandId, matchChannelTopic } from "../multiplayer/helpers";
import type {
  ConcedeMatchRequest, ConcedeMatchResponse, MatchEventsResponse, MatchSyncResponse,
  OnlineGameplayEvent, PlayerVisibleMatchState, PresentationAckRequest, PresentationAckResponse,
  ResolveTurnResponse, SubmitTurnRequest, SubmitTurnResponse,
} from "../multiplayer/protocol";
import { usePrivateBroadcast } from "../multiplayer/usePrivateBroadcast";
import { reconnectDelay, secondsUntil } from "../multiplayer/timing";
import { frameDelay, SPEED_FACTOR, type CombatFrame } from "../store/combatPlayback";
import { conclusionStages, outcomeTitle, presentConclusion, type MatchConclusion } from "../store/matchConclusion";
import { useAppStore, type InspectorTarget, type LogEntry } from "../store/useAppStore";
import { useAuthStore } from "../store/useAuthStore";
import { BattleScreen } from "./BattleScreen";
import { MatchResults } from "./ResultsScreen";
import { BattleLoading, MatchIntroduction, OnlineLoading } from "../components/OnlineMatchArtwork";
import "./matchConclusion.css";

interface LocalBattle {
  sequence: number;
  startedPlaybackThrough?: number;
  turn: number;
  draft: PlanEntry[];
  submit?: SubmitTurnRequest;
  concede?: ConcedeMatchRequest;
  ack?: PresentationAckRequest;
}
interface Playback {
  frames: CombatFrame[];
  index: number;
  turn: number;
  through: number;
  logs: LogEntry[];
}

function readBattle(key: string): LocalBattle {
  try {
    const data: LocalBattle = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (data && Number.isSafeInteger(data.sequence) && data.sequence >= 0 && Array.isArray(data.draft)) {
      // A reload skips any interrupted cinematic. The next sync settles on
      // the server's current view and retrieves any newer, unplayed records.
      const started = data.startedPlaybackThrough;
      return Number.isSafeInteger(started) && started! > data.sequence
        ? { ...data, sequence: started!, startedPlaybackThrough: undefined } : data;
    }
  } catch { /* the server can restore without local storage */ }
  return { sequence: 0, turn: 0, draft: [] };
}

function eventLog(events: readonly OnlineGameplayEvent[]): LogEntry[] {
  return events.filter(({ event }) => event.type !== "ONLINE_PLAYBACK").map(({ sequence, event }) => {
    const lane = event.data?.lane;
    return { ...event, id: sequence, lane: lane === 0 || lane === 1 || lane === 2 ? lane : undefined };
  });
}

function asPlan(view: PlayerView): PlanEntry[] {
  return view.ownQueue.flatMap((entry) => {
    const card = view.hand.find((item) => item.instanceId === entry.cardInstanceId);
    return card ? [{ ...entry, definitionId: card.definitionId }] : [];
  });
}

export function OnlineBattleScreen({ accountId, matchId, onExit, onReturn }: {
  accountId: string;
  matchId: string;
  onExit: () => void;
  onReturn: (mode: "quick" | "room") => void;
}) {
  const t = useText();
  const storageKey = `tin-elaka.battle.${accountId}.${matchId}`;
  const [local, setLocal] = useState(() => readBattle(storageKey));
  const localRef = useRef(local);
  const updateLocal = useCallback((update: (current: LocalBattle) => LocalBattle) => {
    const next = update(localRef.current);
    localRef.current = next;
    setLocal(next);
    try { sessionStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* recovery can use server state */ }
  }, [storageKey]);

  const [snapshot, setSnapshot] = useState<PlayerVisibleMatchState | null>(null);
  const [intro, setIntro] = useState(false);
  const introductionSeen = useRef(local.turn !== 0);
  const latest = useRef<PlayerVisibleMatchState | null>(null);
  const [playback, setPlayback] = useState<Playback | null>(null);
  const play = useRef<Playback | null>(null);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [networkError, setNetworkError] = useState(false);
  const [pending, setPending] = useState(false);
  const sending = useRef(false);
  const [concedeOpen, setConcedeOpen] = useState(false);
  const [inspector, setInspector] = useState<InspectorTarget | null>(null);
  const [selection, setSelection] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [clock, setClock] = useState(() => Date.now());
  const clockOffset = useRef(0);
  const clockUncertainty = useRef(350);
  const [connectionNote, setConnectionNote] = useState<string | null>(null);
  const interrupted = useRef(false);
  const [conclusion, setConclusion] = useState<MatchConclusion | null>(null);
  const [revealMs, setRevealMs] = useState<number | null>(null);
  const conclusionStarted = useRef(false);
  const mounted = useRef(false);
  const syncing = useRef(false);
  const needsSync = useRef(false);
  const recoverRevision = useRef(-1);
  const ackAttempted = useRef<string | null>(null);
  const recoveredCommand = useRef<string | null>(null);
  const concedeAttemptedRevision = useRef(-1);
  const prefs = useAppStore((state) => state.prefs);
  const profile = useAuthStore((state) => state.profile);
  const reduced = prefs.reducedMotion || !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const speed = SPEED_FACTOR[prefs.playbackSpeed];
  const frame = playback?.frames[playback.index] ?? null;
  const quickMatch = snapshot?.match.matchType === "MATCHMAKING";

  useEffect(() => {
    if (!snapshot || introductionSeen.current) return;
    introductionSeen.current = true;
    if ((quickMatch || !reduced) && snapshot.match.status === "PLANNING" && snapshot.view.turn === 1) setIntro(true);
  }, [snapshot, reduced, quickMatch]);
  useEffect(() => {
    if (!intro) return;
    const timer = window.setTimeout(() => setIntro(false), quickMatch ? 3200 : 1550);
    return () => window.clearTimeout(timer);
  }, [intro, quickMatch]);

  const sync = useCallback(async () => {
    if (!mounted.current) return;
    needsSync.current = true;
    if (syncing.current) return;
    syncing.current = true;
    try {
      do {
        needsSync.current = false;
        const current = localRef.current;
        const cursor = play.current?.through ?? current.sequence;
        const sentAt = Date.now();
        const result = await onlineRequest<MatchSyncResponse>(accountId, "match-sync", {
          matchId, afterSequence: cursor, knownRevision: latest.current?.match.stateRevision,
        });
        const state = result.state;
        const receivedAt = Date.now();
        const events = [...result.events];
        let items = result.events;
        while (items.length === 500 && items.at(-1)!.sequence < result.latestSequence) {
          const page = await onlineRequest<MatchEventsResponse>(accountId, "match-events", {
            matchId, afterSequence: items.at(-1)!.sequence, limit: 500,
          });
          items = page.events.filter((entry) => entry.sequence <= result.latestSequence);
          events.push(...items);
        }
        if (!mounted.current) return;
        const previous = latest.current;
        if (previous && previous.match.stateRevision > state.match.stateRevision) continue;
        clockOffset.current = Date.parse(state.serverTime) - (sentAt + receivedAt) / 2;
        clockUncertainty.current = Math.max(350, (receivedAt - sentAt) / 2 + 150);
        setClock(receivedAt);
        if (previous && previous.view.turn !== state.view.turn && current.submit && current.submit.turnNumber < state.view.turn) {
          setConnectionNote("Turn already resolved");
        }

        const firstLoadWithoutCursor = cursor === 0 && previous === null && current.turn === 0;
        const records = events.filter((entry) => entry.event.type === "ONLINE_PLAYBACK" &&
          (!firstLoadWithoutCursor || entry.stateRevision === state.presentation?.revision));
        const playbackFrames = records.flatMap(({ event }) => (event.data?.frames ?? []) as CombatFrame[]);
        const logs = eventLog(events);
        if (!play.current && playbackFrames.length > 0) {
          const next = { frames: playbackFrames, index: 0, turn: records[0]!.turnNumber, through: result.latestSequence, logs };
          play.current = next;
          setPlayback(next);
        } else if (!play.current) {
          if (logs.length) setLog((previousLog) => [...previousLog, ...logs]);
        } else if (events.length) {
          // A concession can arrive during playback. Leave the current frames
          // intact and append only new log entries from the authoritative stream.
          play.current.through = result.latestSequence;
          play.current.logs.push(...logs);
        }
        updateLocal((old) => ({
          ...old,
          sequence: play.current ? old.sequence : result.latestSequence,
          startedPlaybackThrough: play.current?.through,
          turn: state.view.turn,
          draft: old.turn !== state.view.turn ? [] : old.draft,
          submit: state.match.status !== "PLANNING" || state.planning.submitted ||
            old.submit?.turnNumber !== state.view.turn ? undefined : old.submit,
          concede: state.match.status === "COMPLETED" ? undefined : old.concede,
          ack: old.ack?.revision === state.presentation?.revision ? old.ack : undefined,
        }));
        if (previous && previous.view.turn !== state.view.turn) setSelection(null);
        if (!previous) setError(null);
        latest.current = state;
        setSnapshot(state);
        setNetworkError(false);
      } while (mounted.current && needsSync.current);
    } catch (err) {
      if (mounted.current) {
        setError(err instanceof Error ? err.message : "Could not sync the battle.");
        setNetworkError(true);
      }
    } finally {
      syncing.current = false;
    }
  }, [accountId, matchId, updateLocal]);

  useEffect(() => {
    mounted.current = true;
    void sync();
    return () => { mounted.current = false; };
  }, [sync]);
  const completed = snapshot?.match.status === "COMPLETED" || snapshot?.match.status === "ABANDONED";
  const connection = usePrivateBroadcast(completed ? null : matchChannelTopic(matchId), "match_sync", () => void sync(), retryKey);
  const deadline = snapshot?.match.status === "PLANNING" ? snapshot.planning.deadline : null;
  const phaseDeadline = deadline ?? snapshot?.presentation?.deadline ?? null;
  const timed = snapshot?.match.timed === true;
  const remaining = timed ? secondsUntil(deadline, clockOffset.current, clock) : null;
  useEffect(() => {
    if (!timed || completed) return;
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    const heartbeat = window.setInterval(() => {
      if (!document.hidden && navigator.onLine) void sync();
    }, 30_000);
    return () => { window.clearInterval(timer); window.clearInterval(heartbeat); };
  }, [timed, completed, sync]);
  useEffect(() => {
    if (!timed || completed || !phaseDeadline) return;
    const wait = Math.max(0, Date.parse(phaseDeadline) - (Date.now() + clockOffset.current)) + clockUncertainty.current;
    const timer = window.setTimeout(() => void sync(), wait);
    return () => window.clearTimeout(timer);
  }, [timed, completed, phaseDeadline, sync]);
  useEffect(() => {
    if (completed || (!networkError && connection !== "disconnected")) return;
    interrupted.current = true;
    let active = true;
    let count = 0;
    let timer: number;
    const schedule = () => {
      timer = window.setTimeout(async () => {
        if (navigator.onLine) await sync();
        if (active && ++count < 6) schedule();
      }, reconnectDelay(count));
    };
    schedule();
    return () => { active = false; window.clearTimeout(timer); };
  }, [completed, networkError, connection, sync]);
  useEffect(() => {
    if (connection === "connected" && !networkError && interrupted.current) {
      interrupted.current = false;
      setConnectionNote("Connection restored");
    }
  }, [connection, networkError]);
  useEffect(() => {
    if (!connectionNote) return;
    const timer = window.setTimeout(() => setConnectionNote(null), 3500);
    return () => window.clearTimeout(timer);
  }, [connectionNote]);

  const finishPlayback = useCallback(() => {
    const current = play.current;
    if (!current) return;
    play.current = null;
    setPlayback(null);
    setLog((rows) => [...rows, ...current.logs]);
    updateLocal((old) => ({ ...old, sequence: current.through, startedPlaybackThrough: undefined }));
  }, [updateLocal]);
  useEffect(() => {
    if (!playback) return;
    const timer = window.setTimeout(() => {
      const current = play.current;
      if (!current) return;
      if (current.index + 1 >= current.frames.length || speed === 0) finishPlayback();
      else {
        play.current = { ...current, index: current.index + 1 };
        setPlayback(play.current);
      }
    }, frameDelay(frame, prefs.playbackSpeed, reduced, prefs.cinematicAbilities !== false));
    return () => window.clearTimeout(timer);
  }, [playback, frame, prefs.playbackSpeed, prefs.cinematicAbilities, reduced, speed, finishPlayback]);
  useEffect(() => {
    if (!timed || !playback || !snapshot) return;
    // The shared planning timestamp wins if a device is still animating an
    // old turn at a slow playback setting or after a background interruption.
    if (snapshot.match.status === "PLANNING" && snapshot.view.turn > playback.turn) finishPlayback();
  }, [timed, playback, snapshot, finishPlayback]);

  const handleError = useCallback((err: unknown) => {
    const message = err instanceof Error ? err.message : "The server did not confirm the action.";
    setError(message);
    if (err instanceof OnlineRequestError && err.uncertain) setNetworkError(true);
  }, []);
  const acknowledge = useCallback(async (retry = false) => {
    const state = latest.current;
    const window = state?.presentation;
    if (!window || window.acknowledged || play.current) return;
    const request = localRef.current.ack ?? { matchId, revision: window.revision, commandId: createCommandId() };
    if (!retry && ackAttempted.current === request.commandId) return;
    ackAttempted.current = request.commandId;
    updateLocal((old) => ({ ...old, ack: request }));
    try {
      await onlineRequest<PresentationAckResponse>(accountId, "presentation-ack", request);
    } catch (err) {
      if (mounted.current && (!(err instanceof OnlineRequestError) ||
          !["MATCH_NOT_PRESENTING", "REVISION_CONFLICT", "MATCH_ALREADY_FINISHED"].includes(err.code))) handleError(err);
    } finally {
      if (mounted.current) void sync();
    }
  }, [accountId, matchId, sync, updateLocal, handleError]);
  useEffect(() => {
    if (snapshot?.presentation && !playback) void acknowledge();
  }, [snapshot?.presentation, playback, acknowledge]);

  const recovering = snapshot?.match.status === "RESOLVING" || (snapshot?.planning.submitted && snapshot.planning.opponentSubmitted);
  const waitingForTurn = !completed && !playback && (recovering ||
    snapshot?.match.status === "PRESENTATION" || snapshot?.planning.submitted || (pending && !!local.submit));
  const turnIsEnding = recovering || (pending && !!local.submit) || snapshot?.match.status === "PRESENTATION";
  useEffect(() => {
    if (!waitingForTurn) return;
    // Realtime normally wakes the board. Check the server while the local
    // player is locked so a missed notification can't strand the turn UI.
    let active = true;
    let timer: number;
    let delay = turnIsEnding ? 750 : 2000;
    const schedule = () => {
      timer = window.setTimeout(async () => {
        if (!document.hidden && navigator.onLine && !syncing.current) await sync();
        delay = Math.min(delay * 2, 5000);
        if (active) schedule();
      }, delay);
    };
    schedule();
    return () => { active = false; window.clearTimeout(timer); };
  }, [waitingForTurn, turnIsEnding, sync]);

  // Wait for the server's existing resolution lease before attempting recovery.
  const resolutionRevision = snapshot?.match.stateRevision;
  const resolve = useCallback(async () => {
    const state = latest.current;
    if (!state || (state.match.status !== "RESOLVING" && !(state.planning.submitted && state.planning.opponentSubmitted))) return;
    try {
      await onlineRequest<ResolveTurnResponse>(accountId, "resolve-turn", {
        matchId, turnNumber: state.match.currentTurn, expectedRevision: state.match.stateRevision,
      });
    } catch (err) {
      if (mounted.current && err instanceof OnlineRequestError && err.uncertain) handleError(err);
    } finally {
      if (mounted.current) void sync();
    }
  }, [accountId, matchId, sync, handleError]);
  useEffect(() => {
    if (!recovering || resolutionRevision === undefined || recoverRevision.current === resolutionRevision) return;
    const timer = window.setTimeout(() => {
      recoverRevision.current = resolutionRevision;
      void resolve();
    }, 31_000);
    return () => window.clearTimeout(timer);
  }, [recovering, resolutionRevision, resolve]);

  async function send(kind: "submit" | "concede", pass = false) {
    if (sending.current || !latest.current) return;
    const state = latest.current;
    const retry = localRef.current[kind];
    if (kind === "submit" && !retry && (!editable || state.match.status !== "PLANNING")) return;
    if (state.match.status === "COMPLETED" || state.match.status === "ABANDONED") return;
    sending.current = true;
    setPending(true);
    setError(null);
    try {
      if (kind === "submit") {
        const request = localRef.current.submit ?? {
          matchId, commandId: createCommandId(), expectedRevision: state.match.stateRevision,
          turnNumber: state.view.turn,
          actions: pass ? [] : localRef.current.draft.map(({ cardInstanceId, lane }) => ({ cardInstanceId, lane })),
        };
        updateLocal((old) => ({ ...old, submit: request }));
        await onlineRequest<SubmitTurnResponse>(accountId, "submit-turn", request);
        if (mounted.current) { setSelection(null); playUiSound("lock"); }
      } else {
        const request = localRef.current.concede ?? {
          matchId, commandId: createCommandId(),
        };
        concedeAttemptedRevision.current = state.match.stateRevision;
        updateLocal((old) => ({ ...old, concede: request }));
        await onlineRequest<ConcedeMatchResponse>(accountId, "concede", request);
      }
    } catch (err) {
      if (mounted.current) {
        const shouldRetry = err instanceof OnlineRequestError && (err.uncertain ||
          (kind === "concede" && err.code === "REVISION_CONFLICT"));
        if (!shouldRetry) updateLocal((old) => ({ ...old, [kind]: undefined }));
        handleError(err);
      }
    } finally {
      if (mounted.current) {
        setPending(false);
        sending.current = false;
        setConcedeOpen(false);
        void sync();
      }
    }
  }

  const submitCommand = useRef(send);
  submitCommand.current = send;
  useEffect(() => {
    const state = latest.current;
    if (connectionNote !== "Connection restored" || !state || pending || !local.submit ||
        state.planning.submitted || state.match.status !== "PLANNING" ||
        state.view.turn !== local.submit.turnNumber || recoveredCommand.current === local.submit.commandId) return;
    recoveredCommand.current = local.submit.commandId;
    void submitCommand.current("submit");
  }, [connectionNote, pending, local.submit]);
  useEffect(() => {
    const state = latest.current;
    if (state && local.concede && !pending && concedeAttemptedRevision.current >= 0 &&
        state.match.stateRevision > concedeAttemptedRevision.current &&
        (state.match.status === "PLANNING" || state.match.status === "PRESENTATION") && !state.view.result) {
      void submitCommand.current("concede");
    }
  }, [snapshot, local.concede, pending]);

  const result = snapshot?.match.status === "COMPLETED" && !playback ? snapshot.view.result : null;
  useEffect(() => {
    if (!result || conclusionStarted.current) return;
    conclusionStarted.current = true;
    const presentation = presentConclusion(prefs.playbackSpeed, reduced, result.reason === "CONCESSION");
    if (presentation) setConclusion(presentation);
    else setRevealMs(0);
    void useAuthStore.getState().refreshStats();
  }, [result, prefs.playbackSpeed, reduced]);
  useEffect(() => {
    if (!conclusion) return;
    const index = conclusionStages.indexOf(conclusion.stage);
    const next = conclusionStages[index + 1];
    const timer = window.setTimeout(() => {
      if (next) setConclusion({ ...conclusion, stage: next });
      else { setRevealMs(conclusion.durations[3]); setConclusion(null); }
    }, conclusion.durations[index]);
    return () => window.clearTimeout(timer);
  }, [conclusion]);

  const scene = result && snapshot && (revealMs !== null || (conclusion && conclusion.stage !== "settle"))
    ? outcomeTitle(result, snapshot.viewer.faction).toLowerCase() as "victory" | "defeat" | "draw" : "battle";
  useEffect(() => {
    if (snapshot) gameAudio.setScene({ track: scene, key: `${scene}:${matchId}` });
  }, [scene, matchId, !!snapshot]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => {
    gameAudio.cancelCombat();
    gameAudio.setScene({ track: "menu", key: "menu" });
  }, []);
  const lastFrame = useRef<CombatFrame | null>(null);
  const previousView = useRef<PlayerView | null>(null);
  useEffect(() => {
    if (frame && frame !== lastFrame.current && speed) gameAudio.playCombat(combatSounds(frame, previousView.current, 0), speed);
    if (!frame && lastFrame.current) gameAudio.cancelCombat();
    lastFrame.current = frame;
    previousView.current = frame?.view ?? snapshot?.view ?? null;
  }, [frame, snapshot?.view, speed]);
  const turnCue = useRef(0);
  const planningTurn = snapshot?.match.status === "PLANNING" ? snapshot.view.turn : null;
  useEffect(() => {
    if (!frame && planningTurn !== null && turnCue.current !== planningTurn) {
      turnCue.current = planningTurn;
      gameAudio.playCombat(["turn"], speed);
    }
  }, [frame, planningTurn, speed]);

  const retry = () => {
    setError(null);
    setRetryKey((key) => key + 1);
    void sync().then(() => {
      if (!mounted.current) return;
      if (localRef.current.concede) void send("concede");
      else if (localRef.current.submit) void send("submit");
      else if (latest.current?.presentation) void acknowledge(true);
      else if (recovering) void resolve();
    });
  };
  const editable = !!snapshot && snapshot.match.status === "PLANNING" && !snapshot.planning.submitted &&
    remaining !== 0 && !playback && !pending && !local.submit && !local.concede;
  const retryNeeded = networkError || connection === "disconnected" ||
    (!pending && (!!local.concede || (!!local.submit && !!error) || (!!local.ack && !!error)));
  const opponentLastSeen = snapshot?.opponent?.lastSeenAt;
  const opponentDisconnected = timed && !completed && !!opponentLastSeen &&
    clock + clockOffset.current - Date.parse(opponentLastSeen) > 70_000;
  const message = retryNeeded ? "Reconnecting…" :
    snapshot?.match.status === "PRESENTATION" ? (snapshot.presentation?.acknowledged ? "Waiting for opponent" : "Finishing turn…") :
    recovering || (pending && local.submit && snapshot?.planning.opponentSubmitted) ? "Resolving combat…" :
    pending ? (local.submit ? "Locking turn…" : "Conceding…") :
    remaining === 0 ? "Turn deadline reached" : opponentDisconnected ? "Opponent disconnected" :
    snapshot?.planning.submitted ? "Waiting for opponent" : null;

  if (!snapshot && !error) return <BattleLoading />;
  if (!snapshot || snapshot.match.status === "ABANDONED") return (
    <OnlineLoading title={snapshot ? t("Battle abandoned") : t("Could not connect to battle")}>
      {snapshot ? <p>{t("Both players missed turns or the battle expired.")}</p> : <p role="alert">{error && t(error)}</p>}
      <div className="te-actions">
        {!snapshot && <button type="button" className="te-action te-action--primary" onClick={retry}>{t("Retry Connection")}</button>}
        <button type="button" className="te-action" onClick={() => onReturn("room")}>{t("Private Battles")}</button>
        <button type="button" className="te-action" onClick={onExit}>{t("Main Menu")}</button>
      </div>
    </OnlineLoading>
  );

  if (revealMs !== null && snapshot.view.result) return <div className="te-shell"><main className="te-shell__main">
    <MatchResults view={snapshot.view} log={log} revealMs={revealMs} actions={<>
      <button type="button" className="te-action te-action--primary" onClick={() => onReturn(snapshot.match.matchType === "MATCHMAKING" ? "quick" : "room")}>
        {snapshot.match.matchType === "MATCHMAKING" ? t("Quick Match") : t("Private Battles")}
      </button>
      <button type="button" className="te-action te-action--quiet" onClick={onExit}>{t("Main Menu")}</button>
    </>} />
  </main></div>;

  const side = snapshot.viewer.faction;
  if (quickMatch && !frame && !completed && (intro ||
    (!introductionSeen.current && snapshot.match.status === "PLANNING" && snapshot.view.turn === 1))) {
    return <MatchIntroduction side={side} local={profile} opponent={snapshot.opponent} matchFound />;
  }
  const ownPlan = snapshot.planning.submitted ? asPlan(snapshot.view) : local.draft;
  const isPlanning = snapshot.match.status === "PLANNING";
  const isAnimating = !!frame || snapshot.match.status === "PRESENTATION";
  // Only the presentation view is changed. Neither score ordering nor authoritative
  // faction ownership is flipped, and the transport snapshot remains untouched.
  const view: PlayerView = frame && playback ? { ...frame.view, phase: "RESOLVE", turn: playback.turn } : (isPlanning && !recovering ? {
    ...snapshot.view,
    locked: { ...snapshot.view.locked, [side]: !editable },
    energy: editable ? snapshot.view.energy : {
      ...snapshot.view.energy, [side]: snapshot.view.energy[side] - planCost(ownPlan, side, snapshot.view.rules),
    },
  } : isAnimating || recovering ? { ...snapshot.view, phase: "RESOLVE", turn: snapshot.match.currentTurn } : snapshot.view);

  return <>{intro && !reduced && !frame && !completed &&
    <MatchIntroduction side={side} local={profile} opponent={snapshot.opponent} />}
    <BattleScreen online={{
    view, ownPlan: isPlanning && !frame ? ownPlan : [], log, frame, conclusion,
    matchSeed: 0, recentIds: [], timerDeadline: deadline ? Date.parse(deadline) : null, timerRemainingMs: (remaining ?? 0) * 1000,
    selectedCardId: selection, errorMessage: error && t(error), inspector, confirmConcede: concedeOpen,
    identities: { [side]: profile ?? undefined, [otherSide(side)]: snapshot.opponent ?? undefined },
    statusMessage: message && t(message), connectionNote: connectionNote ? t(connectionNote) : opponentDisconnected ? t("Opponent disconnected") : null,
    sync: () => void sync(), retry: retryNeeded ? retry : undefined,
    selectCard: (id) => { if (editable) setSelection(id); },
    queuePlay: (lane: LaneIndex, cardId = selection ?? undefined) => {
      if (!editable || !cardId) return;
      const card = view.hand.find((item) => item.instanceId === cardId);
      const legality = getLaneLegality(view, localRef.current.draft, cardId)[lane];
      if (!card || !legality.legal) { setError(legality.reason ?? "This card cannot deploy here."); return; }
      updateLocal((old) => ({ ...old, draft: [...old.draft, { cardInstanceId: cardId, lane, definitionId: card.definitionId }] }));
      setError(null);
      setSelection(null);
    },
    removePlay: (id) => {
      if (editable) updateLocal((old) => ({ ...old, draft: old.draft.filter((item) => item.cardInstanceId !== id) }));
    },
    reorderPlan: (id, direction) => {
      if (!editable) return;
      updateLocal((old) => {
        const draft = [...old.draft];
        const from = draft.findIndex((item) => item.cardInstanceId === id);
        const to = from + direction;
        if (from < 0 || to < 0 || to >= draft.length) return old;
        [draft[from], draft[to]] = [draft[to]!, draft[from]!];
        return { ...old, draft };
      });
    },
    clearPlan: () => { if (editable) updateLocal((old) => ({ ...old, draft: [] })); },
    lockPlan: () => void send("submit"),
    passTurn: () => void send("submit", true),
    concede: () => void send("concede"),
    setConfirmConcede: setConcedeOpen,
    skipResolution: finishPlayback,
    skipConclusion: () => { setConclusion(null); setRevealMs(0); },
    inspect: setInspector,
    dismissError: () => setError(null),
  }} /></>;
}
