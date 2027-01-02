import { useText } from "../../i18n/useText";
import { useContext, type PointerEvent } from "react";
import { CombatPresentation } from "./combatPresentation";
import { CharacterCard } from "../cards";
import type { FitSingleLineOptions } from "../cards/useFitText";
import type { PlayerView, Side } from "../../engine/types";
import { planningEnergy, type PlanEntry } from "../../engine/planning";
import { cardDataForDefinitionId } from "./battlefieldData";
import type { CharacterCardData } from "../cards/types";
import { useTouchHold } from "./useTouchHold";

/**
 * Hand cards can shrink below the 120px showcase minimum on phones and short
 * landscape viewports, so allow the name to keep shrinking instead of clipping.
 * Deployed cards use the card kit's own battlefield defaults.
 */
const HAND_NAME_FIT: FitSingleLineOptions = {
  minFontSize: 11,
  minScale: 0.3,
  safetyScale: 0.1,
  step: 0.975,
};

interface PlayerHandProps {
  view: PlayerView;
  humanSide: Side;
  plan: PlanEntry[];
  selectedCardId: string | null;
  /** PLAN phase and the human plan is not locked. */
  editable: boolean;
  onInspectCard: (definitionId: string, instanceId: string) => void;
  onSelectCard: (instanceId: string | null) => void;
  onPointerCard: (event: PointerEvent<HTMLElement>, id: string, card: CharacterCardData) => void;
  suppressInspect: () => boolean;
  clearClickGuard: () => void;
  lifted?: string;
}

/**
 * Queued cards occupy their reserved battlefield slots until undone.
 * Unaffordable cards remain inspectable in the hand.
 */
export function PlayerHand({
  view,
  humanSide,
  plan,
  selectedCardId,
  editable,
  onInspectCard,
  onSelectCard,
  onPointerCard,
  suppressInspect,
  clearClickGuard,
  lifted,
}: PlayerHandProps) {
  const t = useText();
  const { frame } = useContext(CombatPresentation);
  const touch = useTouchHold();
  const energy = planningEnergy(view, plan);
  const queued = new Set(plan.map((item) => item.cardInstanceId));
  const hand = view.hand.filter((card) => !queued.has(card.instanceId));

  return (
    <div className="bf-hand" data-testid="hand" role="group" aria-label={t("Your hand")}
      onPointerDownCapture={clearClickGuard}
      onKeyDownCapture={(event) => { if (event.key === "Enter" || event.key === " ") clearClickGuard(); }}>
      {hand.length === 0 ? (
        <p className="bf-hand__empty">{t("No cards in hand.")}</p>
      ) : (
        hand.map((card) => {
          const data = cardDataForDefinitionId(card.definitionId, humanSide, view.rules);
          if (!data) return null;
          const selected = selectedCardId === card.instanceId;
          const unaffordable = editable && data.energy > energy.remaining;
          const cardClass = [
            "bf-hand__card",
            unaffordable ? "bf-hand__card--unaffordable" : "",
          ]
            .filter(Boolean)
            .join(" ");

          return (
            <div
              key={card.instanceId}
              className="bf-hand__slot"
              data-drawn={frame?.events.some((event) => event.type === "CARD_DRAWN" && event.data?.instanceId === card.instanceId)}
              data-selected={selected ? "true" : "false"}
              data-unaffordable={unaffordable ? "true" : "false"}
              data-lifted={card.instanceId === lifted}
              {...touch.handlers}
              onPointerDown={(event) => {
                if (!(event.target instanceof Element) || !event.target.closest(".bf-hand__card")) return;
                touch.start(event, () => onInspectCard(data.id, card.instanceId));
                if (event.pointerType !== "touch" && editable && !unaffordable) {
                  onPointerCard(event, card.instanceId, data);
                }
              }}
            >
              <CharacterCard
                {...data}
                variant="default"
                fitOptions={HAND_NAME_FIT}
                selected={selected}
                actionLabel={t("Inspect")}
                className={cardClass}
                onSelect={(event) => {
                  const activation = touch.activation(event);
                  if (activation === "ignore" || suppressInspect()) return;
                  if (activation === "tap" && editable && !unaffordable) {
                    onSelectCard(selected ? null : card.instanceId);
                  } else onInspectCard(data.id, card.instanceId);
                }}
                testId={`hand-card-${card.instanceId}`}
              />

              <div className="bf-hand__meta">
                {unaffordable ? (
                  <span className="bf-hand__tag bf-hand__tag--need">
                    {t("Need {energy}", { energy: data.energy })}
                  </span>
                ) : null}
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}
