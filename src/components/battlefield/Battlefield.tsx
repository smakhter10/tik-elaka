import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ListOrdered, X } from "lucide-react";
import type { LaneIndex, PlayerView, Side } from "../../engine/types";
import { otherSide } from "../../engine/helpers";
import { getCardDefinition } from "../../data/index";
import {
  getLaneLegality,
  getReservedSlots,
  planCost,
  planningEnergy,
  type PlanEntry,
} from "../../engine/planning";
import { BattlefieldBackground } from "./BattlefieldBackground";
import { MatchHUD } from "./MatchHUD";
import { BattlefieldLane } from "./BattlefieldLane";
import { PlayerHand } from "./PlayerHand";
import { EnergyIndicator } from "./EnergyIndicator";
import { TurnControls } from "./TurnControls";
import { PlanQueuePopover } from "./PlanQueuePopover";
import {
  EffectNotification,
  type EffectNotificationData,
} from "./EffectNotification";
import type { BattlefieldSettings } from "./SettingsMenu";
import "./battlefield.css";

export interface BattlefieldProps {
  view: PlayerView;
  humanSide: Side;
  /** The human's own queued/committed plays (never the opponent's). */
  plan: PlanEntry[];
  selectedCardId: string | null;
  recentIds?: ReadonlySet<string>;
  /** Seconds left on the optional planning timer, or null when inactive. */
  timerSeconds?: number | null;
  notice?: EffectNotificationData | null;
  errorMessage?: string | null;
  settings?: BattlefieldSettings | null;

  onSelectCard: (instanceId: string) => void;
  onQueuePlay: (lane: LaneIndex) => void;
  onRemovePlay: (instanceId: string) => void;
  onReorderPlay: (instanceId: string, direction: -1 | 1) => void;
  onClearPlan: () => void;
  onPassTurn: () => void;
  onLockPlan: () => void;
  onConcedeRequest: () => void;
  onSkipResolution: () => void;
  onInspectUnit: (instanceId: string) => void;
  onInspectLocation: (lane: LaneIndex) => void;
  onInspectHandCard: (definitionId: string) => void;
  onDismissError?: () => void;
}

const EMPTY_RECENT: ReadonlySet<string> = new Set();

/**
 * Between the Realms battlefield. Purely presentational: every authoritative
 * value (phase, turn, initiative, Energy budget, units, scores, legal lanes)
 * arrives through props derived from the engine's redacted PlayerView, and
 * every action is delegated upward to engine-backed callbacks.
 */
export function Battlefield({
  view,
  humanSide,
  plan,
  selectedCardId,
  recentIds = EMPTY_RECENT,
  timerSeconds = null,
  notice = null,
  errorMessage = null,
  settings = null,
  onSelectCard,
  onQueuePlay,
  onRemovePlay,
  onReorderPlay,
  onClearPlan,
  onPassTurn,
  onLockPlan,
  onConcedeRequest,
  onSkipResolution,
  onInspectUnit,
  onInspectLocation,
  onInspectHandCard,
  onDismissError,
}: BattlefieldProps) {
  const botSide = otherSide(humanSide);
  const isPlan = view.phase === "PLAN";
  const isResolve = view.phase === "RESOLVE";
  const locked = view.locked[humanSide];
  const editable = isPlan && !locked;
  const waiting = isPlan && locked;

  const [queueOpen, setQueueOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [hoverLane, setHoverLane] = useState<LaneIndex | null>(null);

  useEffect(() => {
    setHoverLane(null);
  }, [selectedCardId]);

  useEffect(() => {
    if (!queueOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setQueueOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [queueOpen]);

  const energy = planningEnergy(view, plan);
  const queuedCost = planCost(plan);

  const selectedCard = selectedCardId
    ? view.hand.find((card) => card.instanceId === selectedCardId)
    : undefined;
  const selectedDef = selectedCard
    ? getCardDefinition(selectedCard.definitionId)
    : undefined;
  const canTarget = editable && selectedCard !== undefined;
  const selectedCardName = selectedDef?.name ?? null;

  const legality = useMemo(
    () => getLaneLegality(view, plan, canTarget ? selectedCardId : null),
    [view, plan, canTarget, selectedCardId],
  );

  const reservedByLane = useMemo(
    () => getReservedSlots(view, plan, humanSide),
    [view, plan, humanSide],
  );

  const undoLast = () => {
    const last = plan[plan.length - 1];
    if (last) onRemovePlay(last.cardInstanceId);
  };

  let prompt: ReactNode;
  if (editable) {
    const anyLegal = legality.some((lane) => lane.legal);
    if (selectedDef && !anyLegal) {
      prompt = (
        <>
          Selected <strong>{selectedDef.name}</strong> — {legality[0]?.reason ?? "no legal destination"}.
          Pick another card or deselect.
        </>
      );
    } else if (selectedDef) {
      prompt = (
        <>
          Selected <strong>{selectedDef.name}</strong> — choose a glowing location to
          deploy.
        </>
      );
    } else if (plan.length > 0) {
      prompt = (
        <>
          {plan.length} play{plan.length === 1 ? "" : "s"} queued — reorder, undo, or
          lock the turn.
        </>
      );
    } else {
      prompt = (
        <>Select a card from your hand, then tap a glowing location to deploy it.</>
      );
    }
  } else if (waiting) {
    prompt = <>Plan locked — waiting for resolution…</>;
  } else if (isResolve) {
    prompt = (
      <>
        Resolving plays… effects are applied one card at a time, initiative side
        first.
      </>
    );
  } else {
    prompt = <>Match finished.</>;
  }

  return (
    <div
      className="bf"
      data-side={humanSide}
      data-phase={view.phase}
      data-editable={editable ? "true" : "false"}
      data-testid="battlefield"
    >
      <BattlefieldBackground />

      <MatchHUD
        view={view}
        humanSide={humanSide}
        botSide={botSide}
        timerSeconds={timerSeconds}
        settings={settings}
        settingsOpen={settingsOpen}
        onSettingsOpenChange={setSettingsOpen}
      />

      <main className="bf__main" aria-label="Battlefield">
        {view.lanes.map((lane) => (
          <BattlefieldLane
            key={lane.lane}
            view={view}
            lane={lane}
            humanSide={humanSide}
            botSide={botSide}
            reserved={reservedByLane[lane.lane]}
            canTarget={canTarget}
            legality={canTarget ? legality[lane.lane] : null}
            active={hoverLane === lane.lane}
            committed={locked}
            selectedCardName={selectedCardName}
            onDeploy={onQueuePlay}
            onHover={setHoverLane}
            onInspectUnit={onInspectUnit}
            onInspectLocation={onInspectLocation}
            onOpenQueue={() => setQueueOpen(true)}
            recentIds={recentIds}
          />
        ))}

        <div key={view.turn} className="bf-turn-flash" aria-hidden="true">
          <span>Turn {view.turn}</span>
        </div>

        <EffectNotification notification={notice} />

        {errorMessage ? (
          <div role="alert" className="bf-alert" data-testid="battle-error">
            <span className="bf-alert__text">{errorMessage}</span>
            {onDismissError ? (
              <button
                type="button"
                className="bf-alert__close"
                aria-label="Dismiss error"
                onClick={onDismissError}
              >
                <X aria-hidden="true" focusable="false" />
              </button>
            ) : null}
          </div>
        ) : null}
      </main>

      <footer className="bf-dock" aria-label="Hand and match controls">
        <div className="bf-dock__status">
          <p
            className="bf-prompt"
            data-testid="battle-prompt"
            aria-live="polite"
          >
            {prompt}
          </p>
          <button
            type="button"
            className="bf-queue-btn"
            data-testid="queue-summary"
            aria-haspopup="dialog"
            aria-expanded={queueOpen}
            onClick={() => setQueueOpen((open) => !open)}
          >
            <ListOrdered aria-hidden="true" focusable="false" />
            <span>
              {plan.length} card{plan.length === 1 ? "" : "s"} · {queuedCost} Energy
            </span>
          </button>
        </div>

        <div className="bf-dock__main">
          <div className="bf-dock__energy">
            <EnergyIndicator
              remaining={energy.remaining}
              budget={energy.budget}
              spent={energy.spent}
              side={humanSide}
            />
          </div>

          <div className="bf-dock__hand">
            <PlayerHand
              view={view}
              humanSide={humanSide}
              plan={plan}
              selectedCardId={selectedCardId}
              editable={editable}
              committed={locked}
              onSelectCard={onSelectCard}
              onRemoveQueued={onRemovePlay}
              onInspectCard={onInspectHandCard}
            />
          </div>

          <div className="bf-dock__controls">
            <TurnControls
              editable={editable}
              waiting={waiting}
              isResolve={isResolve}
              queueLength={plan.length}
              onLockPlan={onLockPlan}
              onUndo={undoLast}
              onConcedeRequest={onConcedeRequest}
              onSkipResolution={onSkipResolution}
            />
          </div>
        </div>

        {queueOpen ? (
          <PlanQueuePopover
            plan={plan}
            editable={editable}
            committed={locked}
            onClose={() => setQueueOpen(false)}
            onRemovePlay={onRemovePlay}
            onReorderPlay={onReorderPlay}
            onClearPlan={onClearPlan}
            onPassTurn={onPassTurn}
          />
        ) : null}
      </footer>
    </div>
  );
}
