import { useEffect, useMemo, useRef, useState } from "react";
import { useAppStore } from "../store/useAppStore";
import { otherSide } from "../engine/helpers";
import type { Side } from "../engine/types";
import type { PlanEntry } from "../engine/planning";
import { SIDE_LABEL } from "../utils/describe";
import { Battlefield } from "../components/battlefield/Battlefield";
import type { BattlefieldSettings } from "../components/battlefield/SettingsMenu";
import type { EffectNotificationData } from "../components/battlefield/EffectNotification";
import { InspectorModal } from "../components/battlefield/InspectorModal";
import { cardDataForDefinitionId } from "../components/battlefield/battlefieldData";
import { CardDetailModal } from "../components/cards";
import { Modal } from "../components/Modal";

/** Resolution events worth surfacing as a brief banner (engine messages verbatim). */
const NOTICE_EVENT_TYPES: ReadonlySet<string> = new Set([
  "CARD_DEPLOYED",
  "ABILITY_TRIGGERED",
  "POWER_CHANGED",
  "HP_CHANGED",
  "TOKEN_SUMMONED",
  "CHARACTER_MOVED",
  "CHARACTER_REMOVED",
  "LOCATION_TRIGGERED",
  "LOCATION_REVEALED",
]);

const NOTICE_MS = 2600;

export function BattleScreen() {
  const prefs = useAppStore((s) => s.prefs);
  const view = useAppStore((s) => s.view);
  const ownPlan = useAppStore((s) => s.ownPlan);
  const log = useAppStore((s) => s.log);
  const recentIds = useAppStore((s) => s.recentIds);
  const selectedCardId = useAppStore((s) => s.selectedCardId);
  const inspector = useAppStore((s) => s.inspector);
  const errorMessage = useAppStore((s) => s.errorMessage);
  const timerDeadline = useAppStore((s) => s.timerDeadline);
  const timerRemainingMs = useAppStore((s) => s.timerRemainingMs);
  const confirmConcede = useAppStore((s) => s.confirmConcede);

  const selectCard = useAppStore((s) => s.selectCard);
  const queuePlay = useAppStore((s) => s.queuePlay);
  const removePlay = useAppStore((s) => s.removePlay);
  const reorderPlan = useAppStore((s) => s.reorderPlan);
  const clearPlan = useAppStore((s) => s.clearPlan);
  const lockPlan = useAppStore((s) => s.lockPlan);
  const passTurn = useAppStore((s) => s.passTurn);
  const concede = useAppStore((s) => s.concede);
  const setConfirmConcede = useAppStore((s) => s.setConfirmConcede);
  const skipResolution = useAppStore((s) => s.skipResolution);
  const tickTimer = useAppStore((s) => s.tickTimer);
  const inspect = useAppStore((s) => s.inspect);
  const dismissError = useAppStore((s) => s.dismissError);
  const goTo = useAppStore((s) => s.goTo);
  const setTimerEnabled = useAppStore((s) => s.setTimerEnabled);
  const setMirrorDeck = useAppStore((s) => s.setMirrorDeck);

  // Explicit hand-card inspection (the store's selectCard "card" inspector
  // side effect is intentionally ignored so selecting never opens a modal).
  const [inspectCardDefId, setInspectCardDefId] = useState<string | null>(null);
  const [notice, setNotice] = useState<EffectNotificationData | null>(null);

  // UI-only planning timer: runs only while the human is planning, never during resolution.
  useEffect(() => {
    if (timerDeadline === null) return;
    tickTimer();
    const id = window.setInterval(() => tickTimer(), 250);
    return () => window.clearInterval(id);
  }, [timerDeadline, tickTimer]);

  // Transient effect banner derived from newly appended engine log entries.
  const seenLog = useRef<{ firstId: number | undefined; lastId: number | undefined; length: number }>({
    firstId: log[0]?.id,
    lastId: log[log.length - 1]?.id,
    length: log.length,
  });
  useEffect(() => {
    const prev = seenLog.current;
    const firstId = log[0]?.id;
    const lastId = log[log.length - 1]?.id;
    seenLog.current = { firstId, lastId, length: log.length };
    if (log.length === 0) return;
    // A fresh match restarts the log; never flash old history on reset.
    if (log.length <= prev.length && (firstId !== prev.firstId || lastId !== prev.lastId)) return;
    const fresh = log.filter((entry) => entry.id > (prev.lastId ?? -1));
    for (let i = fresh.length - 1; i >= 0; i--) {
      const entry = fresh[i];
      if (!entry) continue;
      if (!NOTICE_EVENT_TYPES.has(entry.type)) continue;
      if (entry.privateTo && entry.privateTo !== prefs.faction) continue;
      setNotice({ id: entry.id, message: entry.message, side: entry.actor });
      break;
    }
  }, [log, prefs.faction]);

  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(null), NOTICE_MS);
    return () => window.clearTimeout(id);
  }, [notice]);

  const humanSide: Side = prefs.faction;
  const botSide = otherSide(humanSide);
  const recentSet = useMemo(() => new Set(recentIds), [recentIds]);

  const settings = useMemo<BattlefieldSettings>(
    () => ({
      timerEnabled: prefs.timerEnabled,
      mirrorDeck: prefs.mirrorDeck,
      onToggleTimer: () => setTimerEnabled(!prefs.timerEnabled),
      onToggleMirrorDeck: () => setMirrorDeck(!prefs.mirrorDeck),
    }),
    [prefs.timerEnabled, prefs.mirrorDeck, setTimerEnabled, setMirrorDeck],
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
    () => (inspectCardDefId ? cardDataForDefinitionId(inspectCardDefId, humanSide) : null),
    [inspectCardDefId, humanSide],
  );

  if (!view) {
    return (
      <div className="bf-fallback">
        <div className="bf-fallback__card">
          <h1 className="bf-fallback__title">No match in progress</h1>
          <p className="bf-fallback__text">
            Start a practice match against the Normal bot to take the battlefield.
          </p>
          <button
            type="button"
            className="bf-fallback__btn"
            onClick={() => goTo("battle")}
          >
            Start Practice Match
          </button>
        </div>
      </div>
    );
  }

  const timerSeconds = timerDeadline !== null ? Math.max(0, Math.ceil(timerRemainingMs / 1000)) : null;
  const modalTarget = inspector && inspector.kind !== "card" ? inspector : null;

  return (
    <>
      <Battlefield
        view={view}
        humanSide={humanSide}
        plan={plan}
        selectedCardId={selectedCardId}
        recentIds={recentSet}
        timerSeconds={timerSeconds}
        notice={notice}
        errorMessage={errorMessage}
        settings={settings}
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
        onInspectHandCard={(definitionId) => setInspectCardDefId(definitionId)}
        onDismissError={dismissError}
      />

      {modalTarget ? (
        <InspectorModal target={modalTarget} view={view} onClose={() => inspect(null)} />
      ) : null}

      {inspectCard ? (
        <CardDetailModal card={inspectCard} onClose={() => setInspectCardDefId(null)} />
      ) : null}

      {confirmConcede ? (
        <Modal
          titleId="concede-dialog-title"
          title="Concede this match?"
          onClose={() => setConfirmConcede(false)}
          testId="concede-dialog"
        >
          <p className="text-sm leading-relaxed text-stone-700">
            Conceding ends the match immediately and awards the win to {SIDE_LABEL[botSide]}. This
            cannot be undone.
          </p>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setConfirmConcede(false)}
              data-testid="cancel-concede"
              autoFocus
            >
              Keep Playing
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={concede}
              data-testid="confirm-concede"
            >
              Concede Match
            </button>
          </div>
        </Modal>
      ) : null}
    </>
  );
}
