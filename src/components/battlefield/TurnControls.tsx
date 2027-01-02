import { useText } from "../../i18n/useText";
import { FastForward, Flag, LoaderCircle, Lock, Undo2 } from "lucide-react";

interface TurnControlsProps {
  /** PLAN phase and the human plan is not locked. */
  editable: boolean;
  /** Human has locked a plan that is waiting to resolve. */
  waiting: boolean;
  waitingLabel?: string | null;
  canSkipResolution?: boolean;
  onSync?: () => void;
  isResolve: boolean;
  queueLength: number;
  onLockPlan: () => void;
  onUndo: () => void;
  onConcedeRequest: () => void;
  onSkipResolution: () => void;
}

/**
 * Match controls: Lock Turn is the single prominent primary action
 * (faction-coloured via CSS, Bangers type); Undo and Concede are compact
 * secondary actions. Skip Resolution replaces Lock Turn while resolving.
 */
export function TurnControls({
  editable,
  waiting,
  waitingLabel,
  canSkipResolution = true,
  onSync,
  isResolve,
  queueLength,
  onLockPlan,
  onUndo,
  onConcedeRequest,
  onSkipResolution,
}: TurnControlsProps) {
  const t = useText();
  if (editable) {
    return (
      <div className="bf-controls" data-mode="plan">
        <button
          type="button"
          className="bf-lock"
          data-testid="lock-turn"
          onClick={onLockPlan}
        >
          <Lock className="bf-lock__icon" aria-hidden="true" focusable="false" />
          <span className="bf-lock__main">{queueLength ? t("Lock Turn") : t("Pass Turn")}</span>
          {queueLength > 0 && (
            <span className="bf-lock__sub">
              {t(queueLength === 1 ? "{count} play" : "{count} plays", { count: queueLength })}
            </span>
          )}
        </button>
        <div className="bf-controls__secondary">
          <button
            type="button"
            className="bf-mini-btn"
            data-testid="undo"
            disabled={queueLength === 0}
            aria-label={t("Undo last queued play")}
            onClick={onUndo}
          >
            <Undo2 aria-hidden="true" focusable="false" />
            <span>{t("Undo")}</span>
          </button>
          <button
            type="button"
            className="bf-mini-btn bf-mini-btn--danger"
            data-testid="concede"
            aria-label={t("Concede match")}
            onClick={onConcedeRequest}
          >
            <Flag aria-hidden="true" focusable="false" />
            <span>{t("Concede")}</span>
          </button>
        </div>
      </div>
    );
  }

  if (isResolve) {
    return (
      <div className="bf-controls" data-mode="resolve">
        {canSkipResolution ? <button
          type="button"
          className="bf-lock bf-lock--resolve"
          data-testid="skip-resolution"
          onClick={onSkipResolution}
        >
          <FastForward className="bf-lock__icon" aria-hidden="true" focusable="false" />
          <span className="bf-lock__main">{t("Skip Resolution")}</span>
        </button> : <div className="bf-lock bf-lock--waiting" role="status">
          <LoaderCircle className="bf-lock__icon bf-lock__progress" aria-hidden="true" focusable="false" />
          <span className="bf-lock__main">{waitingLabel ?? t("Resolving combat…")}</span>
        </div>}
        <div className="bf-controls__secondary">
          <button
            type="button"
            className="bf-mini-btn bf-mini-btn--danger"
            data-testid="concede"
            aria-label={t("Concede match")}
            onClick={onConcedeRequest}
          >
            <Flag aria-hidden="true" focusable="false" />
            <span>{t("Concede")}</span>
          </button>
        </div>
      </div>
    );
  }

  if (waiting) {
    return (
      <div className="bf-controls" data-mode="waiting">
        <div className="bf-lock bf-lock--waiting" role="status" aria-live="polite">
          <Lock className="bf-lock__icon" aria-hidden="true" focusable="false" />
          <span className="bf-lock__main">{waitingLabel ?? t("Plan Locked")}</span>
          {!waitingLabel && <span className="bf-lock__sub">{t("Waiting…")}</span>}
        </div>
        <div className="bf-controls__secondary">
          {onSync && <button type="button" className="bf-mini-btn" onClick={onSync}>{t("Sync Battle")}</button>}
          <button
            type="button"
            className="bf-mini-btn bf-mini-btn--danger"
            data-testid="concede"
            aria-label={t("Concede match")}
            onClick={onConcedeRequest}
          >
            <Flag aria-hidden="true" focusable="false" />
            <span>{t("Concede")}</span>
          </button>
        </div>
      </div>
    );
  }

  return null;
}
