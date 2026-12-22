import { FastForward, Flag, Lock, Undo2 } from "lucide-react";

interface TurnControlsProps {
  /** PLAN phase and the human plan is not locked. */
  editable: boolean;
  /** Human has locked a plan that is waiting to resolve. */
  waiting: boolean;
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
  isResolve,
  queueLength,
  onLockPlan,
  onUndo,
  onConcedeRequest,
  onSkipResolution,
}: TurnControlsProps) {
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
          <span className="bf-lock__main">Lock Turn</span>
          {queueLength === 0 ? (
            <span className="bf-lock__sub">Pass</span>
          ) : (
            <span className="bf-lock__sub">
              {queueLength} play{queueLength === 1 ? "" : "s"}
            </span>
          )}
        </button>
        <div className="bf-controls__secondary">
          <button
            type="button"
            className="bf-mini-btn"
            data-testid="undo"
            disabled={queueLength === 0}
            aria-label="Undo last queued play"
            onClick={onUndo}
          >
            <Undo2 aria-hidden="true" focusable="false" />
            <span>Undo</span>
          </button>
          <button
            type="button"
            className="bf-mini-btn bf-mini-btn--danger"
            data-testid="concede"
            aria-label="Concede match"
            onClick={onConcedeRequest}
          >
            <Flag aria-hidden="true" focusable="false" />
            <span>Concede</span>
          </button>
        </div>
      </div>
    );
  }

  if (isResolve) {
    return (
      <div className="bf-controls" data-mode="resolve">
        <button
          type="button"
          className="bf-lock bf-lock--resolve"
          data-testid="skip-resolution"
          onClick={onSkipResolution}
        >
          <FastForward className="bf-lock__icon" aria-hidden="true" focusable="false" />
          <span className="bf-lock__main">Skip Resolution</span>
        </button>
        <div className="bf-controls__secondary">
          <button
            type="button"
            className="bf-mini-btn bf-mini-btn--danger"
            data-testid="concede"
            aria-label="Concede match"
            onClick={onConcedeRequest}
          >
            <Flag aria-hidden="true" focusable="false" />
            <span>Concede</span>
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
          <span className="bf-lock__main">Plan Locked</span>
          <span className="bf-lock__sub">Waiting…</span>
        </div>
        <div className="bf-controls__secondary">
          <button
            type="button"
            className="bf-mini-btn bf-mini-btn--danger"
            data-testid="concede"
            aria-label="Concede match"
            onClick={onConcedeRequest}
          >
            <Flag aria-hidden="true" focusable="false" />
            <span>Concede</span>
          </button>
        </div>
      </div>
    );
  }

  return null;
}
