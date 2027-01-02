import { useText } from "../../i18n/useText";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { getCharacterIdentity, getFactionCardDefinition } from "../../data/combatV3";
import type { PlayerView, Side } from "../../engine/types";
import type { PlanEntry } from "../../engine/planning";

interface PlanQueuePopoverProps {
  side: Side;
  rules?: PlayerView["rules"];
  plan: PlanEntry[];
  /** Locked/committed plays cannot be edited. */
  editable: boolean;
  committed: boolean;
  onClose: () => void;
  onRemovePlay: (instanceId: string) => void;
  onReorderPlay: (instanceId: string, direction: -1 | 1) => void;
  onClearPlan: () => void;
  onPassTurn: () => void;
}

/**
 * Ordered list of the player's own queued (or committed) plays. Supports
 * removing a single play, moving plays earlier/later, clearing the plan and
 * passing. The engine validates every reorder/removal command.
 */
export function PlanQueuePopover({
  side,
  rules,
  plan,
  editable,
  committed,
  onClose,
  onRemovePlay,
  onReorderPlay,
  onClearPlan,
  onPassTurn,
}: PlanQueuePopoverProps) {
  const t = useText();
  return (
    <>
      <div
        className="bf-queue__backdrop"
        aria-hidden="true"
        onMouseDown={onClose}
      />
      <div
        className="bf-queue"
        role="dialog"
        aria-label={committed ? "Committed plays" : "Plan queue"}
        data-testid="plan-queue-panel"
      >
        <div className="bf-queue__head">
          <h2 className="bf-queue__title">
            {committed ? "Committed Plays" : "Plan Queue"}
          </h2>
          <button
            type="button"
            className="bf-queue__close"
            aria-label={t("Close plan queue")}
            onClick={onClose}
          >
            <X aria-hidden="true" focusable="false" />
          </button>
        </div>

        {plan.length === 0 ? (
          <p className="bf-queue__empty">
            {committed
              ? "No plays were committed this turn."
              : "No plays queued. Use Pass Turn to continue."}
          </p>
        ) : (
          <ol className="bf-queue__list">
            {plan.map((item, index) => {
              const def = getFactionCardDefinition(item.definitionId, side, rules);
              const name = getCharacterIdentity(item.definitionId)?.name ?? "Echo";
              return (
                <li
                  key={item.cardInstanceId}
                  className="bf-queue__item"
                  data-testid={`queue-item-${item.cardInstanceId}`}
                >
                  <span className="bf-queue__order" aria-hidden="true">
                    {index + 1}
                  </span>
                  <span className="bf-queue__info">
                    <span className="bf-queue__name">{name}</span>
                    <span className="bf-queue__meta">
                      {t("Lane") + " "} {item.lane + 1} · {def?.energy ?? 0} {" " + t("Energy")}
                    </span>
                  </span>
                  {editable ? (
                    <span className="bf-queue__actions">
                      <button
                        type="button"
                        className="bf-queue__icon-btn"
                        aria-label={`Move ${name} earlier`}
                        data-testid={`queue-up-${item.cardInstanceId}`}
                        disabled={index === 0}
                        onClick={() => onReorderPlay(item.cardInstanceId, -1)}
                      >
                        <ChevronUp aria-hidden="true" focusable="false" />
                      </button>
                      <button
                        type="button"
                        className="bf-queue__icon-btn"
                        aria-label={`Move ${name} later`}
                        data-testid={`queue-down-${item.cardInstanceId}`}
                        disabled={index === plan.length - 1}
                        onClick={() => onReorderPlay(item.cardInstanceId, 1)}
                      >
                        <ChevronDown aria-hidden="true" focusable="false" />
                      </button>
                      <button
                        type="button"
                        className="bf-queue__icon-btn bf-queue__icon-btn--remove"
                        aria-label={`Remove ${name} from plan`}
                        data-testid={`queue-remove-${item.cardInstanceId}`}
                        onClick={() => onRemovePlay(item.cardInstanceId)}
                      >
                        <X aria-hidden="true" focusable="false" />
                      </button>
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ol>
        )}

        <p className="bf-queue__hint">
          {t("Plays resolve initiative side first, then alternate. Your cards resolve in this order; each play reserves its lane slot.")}
        </p>

        {editable ? (
          <div className="bf-queue__footer">
            <button
              type="button"
              className="bf-queue__foot-btn"
              data-testid="clear-plan"
              disabled={plan.length === 0}
              onClick={onClearPlan}
            >
              {t("Clear plan")}
            </button>
            <button
              type="button"
              className="bf-queue__foot-btn bf-queue__foot-btn--pass"
              data-testid="pass-turn"
              disabled={plan.length === 0}
              onClick={onPassTurn}
            >
              {t("Pass (discard queue)")}
            </button>
          </div>
        ) : null}
      </div>
    </>
  );
}
