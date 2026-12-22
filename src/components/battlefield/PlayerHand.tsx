import { Info } from "lucide-react";
import { CharacterCard } from "../cards";
import type { FitSingleLineOptions } from "../cards/useFitText";
import type { PlayerView, Side } from "../../engine/types";
import { planningEnergy, type PlanEntry } from "../../engine/planning";
import { cardDataForDefinitionId } from "./battlefieldData";

/**
 * Hand cards can shrink below the 120px showcase minimum on phones and short
 * landscape viewports, so allow the name to keep shrinking instead of clipping.
 * Deployed cards use the card kit's own battlefield defaults.
 */
const HAND_NAME_FIT: FitSingleLineOptions = {
  minFontSize: 7,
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
  /** Locked plays are committed instead of queued. */
  committed: boolean;
  onSelectCard: (instanceId: string) => void;
  onRemoveQueued: (instanceId: string) => void;
  onInspectCard: (definitionId: string) => void;
}

/**
 * The player's hand along the bottom of the battlefield. Reuses the approved
 * default CharacterCard; queued cards keep a play-order tag, unaffordable
 * cards are dimmed but remain selectable/inspectable (the engine decides),
 * and every card has an explicit Details action for the full-card modal.
 */
export function PlayerHand({
  view,
  humanSide,
  plan,
  selectedCardId,
  editable,
  committed,
  onSelectCard,
  onRemoveQueued,
  onInspectCard,
}: PlayerHandProps) {
  const energy = planningEnergy(view, plan);
  const orderByCard = new Map<string, number>();
  plan.forEach((item, index) => orderByCard.set(item.cardInstanceId, index + 1));

  return (
    <div className="bf-hand" data-testid="hand" role="group" aria-label="Your hand">
      {view.hand.length === 0 ? (
        <p className="bf-hand__empty">No cards in hand.</p>
      ) : (
        view.hand.map((card) => {
          const data = cardDataForDefinitionId(card.definitionId, humanSide);
          if (!data) return null;
          const order = orderByCard.get(card.instanceId) ?? null;
          const queued = order !== null;
          const selected = selectedCardId === card.instanceId;
          const unaffordable = editable && !queued && data.energy > energy.remaining;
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
              data-selected={selected ? "true" : "false"}
              data-queued={queued ? "true" : "false"}
              data-unaffordable={unaffordable ? "true" : "false"}
            >
              <CharacterCard
                {...data}
                variant="default"
                fitOptions={HAND_NAME_FIT}
                selected={selected}
                disabled={!editable}
                className={cardClass}
                onSelect={() => {
                  if (queued) onRemoveQueued(card.instanceId);
                  else onSelectCard(card.instanceId);
                }}
                testId={`hand-card-${card.instanceId}`}
              />

              <div className="bf-hand__meta">
                {queued ? (
                  <span className="bf-hand__tag bf-hand__tag--queued">
                    <span className="bf-hand__order" aria-hidden="true">
                      {order}
                    </span>
                    <span className="bf-hand__tag-text">
                      {committed ? "Committed" : "Queued"}
                    </span>
                  </span>
                ) : unaffordable ? (
                  <span className="bf-hand__tag bf-hand__tag--need">
                    Need {data.energy}
                  </span>
                ) : null}
                <button
                  type="button"
                  className="bf-hand__inspect"
                  aria-label={`Inspect ${data.name}`}
                  data-testid={`inspect-hand-${card.instanceId}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    onInspectCard(data.id);
                  }}
                >
                  <Info aria-hidden="true" focusable="false" />
                  <span>Details</span>
                </button>
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}
