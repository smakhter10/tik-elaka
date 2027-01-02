import { useText } from "../i18n/useText";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAppStore, type AppState } from "../store/useAppStore";
import { otherSide } from "../engine/helpers";
import type { PublicPlayerIdentity } from "../multiplayer/protocol";
import type { Side } from "../engine/types";
import { getLaneLegality, type PlanEntry } from "../engine/planning";
import { SIDE_LABEL } from "../utils/describe";
import { Battlefield } from "../components/battlefield/Battlefield";
import type { BattlefieldSettings } from "../components/battlefield/SettingsMenu";
import type { EffectNotificationData } from "../components/battlefield/EffectNotification";
import { InspectorModal } from "../components/battlefield/InspectorModal";
import { cardDataForDefinitionId } from "../components/battlefield/battlefieldData";
import { CardDetailModal } from "../components/cards";
import { Modal } from "../components/Modal";
import { EventLog } from "../components/EventLog";
import { AmbientEffects } from "../components/ambient/AmbientEffects";
import { EnvironmentalEffectsControl } from "../components/ambient/EnvironmentalEffectsControl";
import { CombatPresentation } from "../components/battlefield/combatPresentation";
import { frameDelay, SPEED_FACTOR, usesCompactCombatPlayback } from "../store/combatPlayback";
import { preloadImage } from "../components/vfx/spriteFrames";
import { VFX_EFFECTS } from "../data/vfx";
import { BattleConclusion } from "./BattleConclusion";

/** Resolution events worth surfacing as a brief banner (engine messages verbatim). */
const NOTICE_EVENT_TYPES: ReadonlySet<string> = new Set([
  "ABILITY_TRIGGERED",
  "LOCATION_TRIGGERED",
]);


export type OnlineBattlePresentation = Pick<AppState,
  "view" | "ownPlan" | "log" | "frame" | "conclusion" | "skipConclusion" | "matchSeed" | "recentIds" | "selectedCardId" | "inspector" | "errorMessage" | "timerDeadline" | "timerRemainingMs" | "confirmConcede" | "selectCard" | "queuePlay" | "removePlay" | "reorderPlan" | "clearPlan" | "lockPlan" | "passTurn" | "concede" | "setConfirmConcede" | "skipResolution" | "inspect" | "dismissError"
> & { identities: Partial<Record<Side, PublicPlayerIdentity>>; statusMessage: string | null;
  connectionNote?: string | null; sync: () => void; retry?: () => void };

export function BattleScreen({ online }: { online?: OnlineBattlePresentation } = {}) {
  const t = useText();
  const prefs = useAppStore((s) => s.prefs);
  const reduced = prefs.reducedMotion || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const view = useAppStore((s) => online ? online.view : s.view);
  const ownPlan = useAppStore((s) => online ? online.ownPlan : s.ownPlan);
  const log = useAppStore((s) => online ? online.log : s.log);
  const frame = useAppStore((s) => online ? online.frame : s.frame);
  const compactMotion = usesCompactCombatPlayback(frame, prefs.playbackSpeed, reduced);
  const motionSpeed = reduced ? 0 : SPEED_FACTOR[prefs.playbackSpeed] * (compactMotion ? 1.55 : 1);
  const cinematic = prefs.cinematicAbilities !== false && !reduced;
  const presentationFrame = useMemo(() => compactMotion && frame?.spotlight ? {
    ...frame, cinematicDuration: frameDelay(frame, prefs.playbackSpeed, false, cinematic) * motionSpeed,
  } : frame, [frame, compactMotion, cinematic, motionSpeed, prefs.playbackSpeed]);
  const conclusion = useAppStore((s) => online ? online.conclusion : s.conclusion);
  const skipConclusion = useAppStore((s) => online ? online.skipConclusion : s.skipConclusion);
  const battlefield = useRef<HTMLDivElement>(null);
  const matchSeed = useAppStore((s) => online ? online.matchSeed : s.matchSeed);
  const recentIds = useAppStore((s) => online ? online.recentIds : s.recentIds);
  const selectedCardId = useAppStore((s) => online ? online.selectedCardId : s.selectedCardId);
  const inspector = useAppStore((s) => online ? online.inspector : s.inspector);
  const errorMessage = useAppStore((s) => online ? online.errorMessage : s.errorMessage);
  const timerDeadline = useAppStore((s) => online ? online.timerDeadline : s.timerDeadline);
  const timerRemainingMs = useAppStore((s) => online ? online.timerRemainingMs : s.timerRemainingMs);
  const confirmConcede = useAppStore((s) => online ? online.confirmConcede : s.confirmConcede);

  const selectCard = useAppStore((s) => online ? online.selectCard : s.selectCard);
  const queuePlay = useAppStore((s) => online ? online.queuePlay : s.queuePlay);
  const removePlay = useAppStore((s) => online ? online.removePlay : s.removePlay);
  const reorderPlan = useAppStore((s) => online ? online.reorderPlan : s.reorderPlan);
  const clearPlan = useAppStore((s) => online ? online.clearPlan : s.clearPlan);
  const lockPlan = useAppStore((s) => online ? online.lockPlan : s.lockPlan);
  const passTurn = useAppStore((s) => online ? online.passTurn : s.passTurn);
  const concede = useAppStore((s) => online ? online.concede : s.concede);
  const setConfirmConcede = useAppStore((s) => online ? online.setConfirmConcede : s.setConfirmConcede);
  const skipResolution = useAppStore((s) => online ? online.skipResolution : s.skipResolution);
  const tickTimer = useAppStore((s) => s.tickTimer);
  const inspect = useAppStore((s) => online ? online.inspect : s.inspect);
  const dismissError = useAppStore((s) => online ? online.dismissError : s.dismissError);
  const goTo = useAppStore((s) => s.goTo);
  const setTimerEnabled = useAppStore((s) => s.setTimerEnabled);
  const setMirrorDeck = useAppStore((s) => s.setMirrorDeck);
  const setPlaybackSpeed = useAppStore((s) => s.setPlaybackSpeed);
  const setPresentation = useAppStore((s) => s.setPresentation);

  // Explicit hand-card inspection (the store's selectCard "card" inspector
  // side effect is intentionally ignored so selecting never opens a modal).
  const [handInspection, setHandInspection] = useState<{ definition: string; instance: string } | null>(null);
  const focusDeployment = useRef(false);
  const [logMatch, setLogMatch] = useState<number | null>(null);
  const logOpen = logMatch !== null && matchSeed === logMatch;
  const cue = frame?.events.find((event) => NOTICE_EVENT_TYPES.has(event.type));
  const notice: EffectNotificationData | null = cue ? {
    id: cue.id, message: frame?.abilityWithoutChange ? `${cue.message} · No change` : cue.message, side: cue.actor,
  } : null;
  useLayoutEffect(() => {
    if (battlefield.current) battlefield.current.inert = !!conclusion;
  }, [conclusion]);

  // UI-only planning timer: runs only while the human is planning, never during resolution.
  const isOnline = !!online;
  useEffect(() => {
    if (isOnline || timerDeadline === null) return;
    tickTimer();
    const id = window.setInterval(() => tickTimer(), 250);
    return () => window.clearInterval(id);
  }, [timerDeadline, tickTimer, isOnline]);

  useEffect(() => {
    if (reduced || prefs.playbackSpeed === "instant") return;
    for (const effect of Object.values(VFX_EFFECTS)) void preloadImage(effect.sheetUrl);
  }, [prefs.playbackSpeed, reduced]);

  const humanSide: Side = online?.view?.side ?? prefs.faction;
  const botSide = otherSide(humanSide);
  const recentSet = useMemo(() => new Set(recentIds), [recentIds]);

  const settings = useMemo<BattlefieldSettings>(
    () => ({
      timerEnabled: prefs.timerEnabled,
      mirrorDeck: prefs.mirrorDeck,
      playbackSpeed: prefs.playbackSpeed,
      onPlaybackSpeedChange: setPlaybackSpeed,
      reducedMotion: prefs.reducedMotion,
      cinematicAbilities: prefs.cinematicAbilities,
      showCombatLog: prefs.showCombatLog,
      showAudio: true,
      environmentalEffects: <EnvironmentalEffectsControl compact />,
      onPresentationChange: setPresentation,
      onToggleTimer: isOnline ? undefined : () => setTimerEnabled(!prefs.timerEnabled),
      onToggleMirrorDeck: isOnline || view?.rules ? undefined : () => setMirrorDeck(!prefs.mirrorDeck),
    }),
    [isOnline, prefs, setTimerEnabled, setMirrorDeck, setPlaybackSpeed, setPresentation, view?.rules],
  );

  const plan = useMemo<PlanEntry[]>(
    () =>
      ownPlan.map((item) => ({
        cardInstanceId: item.cardInstanceId,
        lane: item.lane,
        definitionId: item.definitionId,
      })),
    [ownPlan],
  );

  const inspectCard = useMemo(
    () => (handInspection ? cardDataForDefinitionId(handInspection.definition, humanSide, view?.rules) : null),
    [handInspection, humanSide, view?.rules],
  );

  if (!view) {
    return (
      <div className="bf-fallback">
        <div className="bf-fallback__card">
          <h1 className="bf-fallback__title">{t("No match in progress")}</h1>
          <p className="bf-fallback__text">
            {t("Start a practice match to take the battlefield.")}
          </p>
          <button
            type="button"
            className="bf-fallback__btn"
            onClick={() => goTo("battle")}
          >
            {t("Start Practice Match")}
          </button>
        </div>
      </div>
    );
  }

  const timerSeconds = timerDeadline !== null ? Math.max(0, Math.ceil(timerRemainingMs / 1000)) : null;
  const modalTarget = inspector && inspector.kind !== "card" ? inspector : null;
  const inspectedDestinations = handInspection && view.phase === "PLAN" && !view.locked[humanSide] &&
    !plan.some((entry) => entry.cardInstanceId === handInspection.instance)
    ? getLaneLegality(view, plan, handInspection.instance) : null;
  const canDeployInspected = inspectedDestinations?.some((lane) => lane.legal);

  return (
    <>
      <CombatPresentation.Provider value={{ frame: presentationFrame, speed: motionSpeed, cinematic }}>
      <div ref={battlefield}>
      <Battlefield
        onOpenLog={prefs.showCombatLog === false ? undefined : () => setLogMatch(matchSeed)}
        view={view}
        humanSide={humanSide}
        identities={online?.identities}
        onlineStatus={online?.statusMessage}
        canSkipResolution={online ? !!frame && prefs.playbackSpeed !== "instant" : undefined}
        onSync={online?.sync}
        plan={plan}
        selectedCardId={selectedCardId}
        recentIds={recentSet}
        timerSeconds={timerSeconds}
        notice={notice}
        errorMessage={errorMessage}
        settings={settings}
        backgroundEffects={<AmbientEffects preset="battle" />}
        onSelectCard={(instanceId) => selectCard(instanceId)}
        onQueuePlay={(lane) => queuePlay(lane)}
        onRemovePlay={(instanceId) => removePlay(instanceId)}
        onReorderPlay={(instanceId, direction) => reorderPlan(instanceId, direction)}
        onClearPlan={clearPlan}
        onPassTurn={passTurn}
        onLockPlan={lockPlan}
        onConcedeRequest={() => setConfirmConcede(true)}
        onSkipResolution={skipResolution}
        onInspectUnit={(instanceId) => inspect({ kind: "unit", instanceId })}
        onInspectLocation={(lane) => inspect({ kind: "location", lane })}
        onInspectHandCard={(definition, instance) => setHandInspection({ definition, instance })}
        onDropCard={(instance, lane) => queuePlay(lane, instance)}
        onDismissError={dismissError}
      />
      </div>

      </CombatPresentation.Provider>

      {online?.retry && !conclusion && <div className="te-online-notice" role="status">
        <span>{online.statusMessage ?? t("Connection interrupted")}</span>
        <button type="button" className="te-action" onClick={online.retry}>{t("Retry Connection")}</button>
      </div>}
      {online?.connectionNote && !online.retry && !conclusion &&
        <div className="te-online-notice te-online-notice--compact" role="status">{online.connectionNote}</div>}
      {conclusion && view.result && <BattleConclusion result={view.result} presentation={conclusion}
        side={humanSide} onSkip={skipConclusion} />}

      {!conclusion && logOpen && (
        <Modal titleId="combat-log-title" title={t("Combat log")} onClose={() => setLogMatch(null)} testId="combat-log" faction={humanSide}>
          <EventLog entries={log} showHeading={false} />
        </Modal>
      )}

      {modalTarget ? (
        <InspectorModal target={modalTarget} view={view} onClose={() => inspect(null)} />
      ) : null}

      {!conclusion && <CardDetailModal card={inspectCard} onClose={() => setHandInspection(null)} focusAfterClose={() => {
        if (!focusDeployment.current) return null;
        focusDeployment.current = false;
        return document.querySelector('[data-testid^="deploy-lane-"]:not(:disabled)');
      }} actions={inspectedDestinations && (
        <>
          <button type="button" className="te-action te-action--primary" disabled={!canDeployInspected} onClick={() => {
            if (!handInspection || !canDeployInspected) return;
            focusDeployment.current = true;
            if (selectedCardId !== handInspection.instance) selectCard(handInspection.instance);
            setHandInspection(null);
          }}>{t("Deploy")}</button>
          {!canDeployInspected && <p>{inspectedDestinations[0]?.reason ?? t("No legal location.")}</p>}
        </>
      )} />}

      {confirmConcede ? (
        <Modal
          titleId="concede-dialog-title"
          title={t("Concede this match?")}
          onClose={() => setConfirmConcede(false)}
          testId="concede-dialog"
          faction={humanSide}
        >
          <p>
            {t("Conceding ends the match immediately and awards the win to {opponent}. This cannot be undone.", {
              opponent: online?.identities[botSide]?.displayName ?? t(SIDE_LABEL[botSide]),
            })}
          </p>
          <div className="te-modal__actions">
            <button
              type="button"
              className="te-action te-action--primary"
              onClick={() => setConfirmConcede(false)}
              data-testid="cancel-concede"
              autoFocus
            >
              {t("Keep Playing")}
            </button>
            <button
              type="button"
              className="te-action te-action--danger"
              onClick={concede}
              data-testid="confirm-concede"
            >
              {t("Concede Match")}
            </button>
          </div>
        </Modal>
      ) : null}
    </>
  );
}
