import { useText } from "../../i18n/useText";
import { CombatPresentation } from "./combatPresentation";
import type { CSSProperties } from "react";
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ListOrdered, X } from "lucide-react";
import type { LaneIndex, PlayerView, Side } from "../../engine/types";
import type { PublicPlayerIdentity } from "../../multiplayer/protocol";
import { otherSide } from "../../engine/helpers";
import { cardDataForDefinitionId } from "./battlefieldData";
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
import { useHandDrag } from "./useHandDrag";
import { CharacterCard } from "../cards";
import { AbilitySpotlight } from "./AbilitySpotlight";
import { CombatMotion } from "./CombatMotion";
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
  identities?: Partial<Record<Side, PublicPlayerIdentity>>;
  onlineStatus?: string | null;
  canSkipResolution?: boolean;
  onSync?: () => void;
  /** The human's own queued/committed plays (never the opponent's). */
  plan: PlanEntry[];
  selectedCardId: string | null;
  recentIds?: ReadonlySet<string>;
  /** Seconds left on the optional planning timer, or null when inactive. */
  timerSeconds?: number | null;
  notice?: EffectNotificationData | null;
  errorMessage?: string | null;
  settings?: BattlefieldSettings | null;
  backgroundEffects?: ReactNode;

  onSelectCard: (instanceId: string | null) => void;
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
  onInspectHandCard: (definitionId: string, instanceId: string) => void;
  onDropCard?: (instanceId: string, lane: LaneIndex) => void;
  onDismissError?: () => void;
  onOpenLog?: () => void;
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
  identities,
  onlineStatus,
  canSkipResolution,
  onSync,
  plan,
  selectedCardId,
  recentIds = EMPTY_RECENT,
  timerSeconds = null,
  notice = null,
  errorMessage = null,
  settings = null,
  backgroundEffects,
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
  onDropCard,
  onDismissError,
  onOpenLog,
}: BattlefieldProps) {
  const t = useText();
  const { frame, speed, cinematic } = useContext(CombatPresentation);
  const spotlight = cinematic && speed > 0 ? frame?.spotlight : undefined;
  const motion = view.rules === "V3" && speed > 0 && frame?.events.some((event) =>
    event.type === "CHARACTER_MOVED" || event.type === "REACTIVATED" || !!event.v3?.drainFrom) ? frame : null;
  const botSide = otherSide(humanSide);
  const isPlan = view.phase === "PLAN";
  const isResolve = view.phase === "RESOLVE";
  const locked = view.locked[humanSide];
  const editable = isPlan && !locked;
  const waiting = isPlan && locked;

  const [queueOpen, setQueueOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [hoverLane, setHoverLane] = useState<LaneIndex | null>(null);
  const [dropFeedback, setDropFeedback] = useState("");
  const board = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<string | null>(null);
  const dragInput = useHandDrag(editable && !!onDropCard, (id, lane) => {
    if (lane === null) { setDropFeedback("Drop on a location to queue an Echo."); return; }
    const destination = getLaneLegality(view, plan, id)[lane];
    if (!destination?.legal) { setDropFeedback(destination?.reason ?? "That location is unavailable."); return; }
    setDropFeedback("");
    onDropCard?.(id, lane);
  });
  const activeCard = dragInput.drag?.id ?? selectedCardId;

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
  const queuedCost = planCost(plan, humanSide, view.rules);

  const selectedCard = activeCard
    ? view.hand.find((card) => card.instanceId === activeCard)
    : undefined;
  const selectedDef = selectedCard
    ? cardDataForDefinitionId(selectedCard.definitionId, humanSide, view.rules)
    : undefined;
  const canTarget = editable && selectedCard !== undefined;
  const selectedCardName = selectedDef?.name ?? null;

  const legality = useMemo(
    () => getLaneLegality(view, plan, canTarget ? activeCard : null),
    [view, plan, canTarget, activeCard],
  );

  const reservedByLane = useMemo(
    () => getReservedSlots(view, plan, humanSide),
    [view, plan, humanSide],
  );

  const undoLast = () => {
    const last = plan[plan.length - 1];
    if (last) onRemovePlay(last.cardInstanceId);
  };

  useLayoutEffect(() => {
    const id = returnFocus.current;
    if (!id) return;
    returnFocus.current = null;
    board.current?.querySelector<HTMLButtonElement>(`[data-testid="hand-card-${CSS.escape(id)}"]`)?.focus();
  }, [plan]);

  let prompt: ReactNode;
  if (editable) {
    const anyLegal = legality.some((lane) => lane.legal);
    if (dropFeedback && !dragInput.drag) {
      prompt = dropFeedback;
    } else if (selectedDef && !anyLegal) {
      prompt = (
        <>
          <strong>{t(selectedDef.name)}</strong> · {t(legality[0]?.reason ?? "No open location")}
        </>
      );
    } else if (selectedDef) {
      prompt = t("Choose a location for {name}.", { name: t(selectedDef.name) });
    } else if (plan.length > 0) {
      prompt = t("{count} queued. Tap a queued card to return it to your hand.", { count: plan.length });
    } else {
      prompt = (
        <>
          <span className="bf-prompt__pointer">{t("Click to inspect. Drag to deploy.")}</span>
          <span className="bf-prompt__touch">{t("Tap card, then location. Hold for details.")}</span>
        </>
      );
    }
  } else if (waiting) {
    prompt = <>{onlineStatus ?? t("Plan locked — waiting for resolution…")}</>;
  } else if (isResolve) {
    prompt = (
      <>
        {frame ? t("Resolving · {stage}", { stage: t(frame.kind) }) : onlineStatus ?? t("Resolving combat…")}
      </>
    );
  } else {
    prompt = <>{t("Match finished.")}</>;
  }

  const queuedCards = t(plan.length === 1 ? "{count} card" : "{count} cards", { count: plan.length });

  return (
    <div
      className="bf"
      data-side={humanSide}
      data-phase={view.phase}
      data-basic-lane={frame?.basic?.lane}
      data-basic-stage={frame?.basic?.stage}
      data-motion={speed === 0 ? "instant" : undefined}
      style={{ "--bf-motion-scale": speed ? 1 / speed : 1 } as CSSProperties}
      data-editable={editable ? "true" : "false"}
      data-dragging={!!dragInput.drag}
      data-draw-focus={spotlight?.impacts.find((impact) => impact.effect === "draw")?.actor}
      data-testid="battlefield"
      ref={board}
    >
      <BattlefieldBackground>{backgroundEffects}</BattlefieldBackground>

      <MatchHUD
        view={view}
        humanSide={humanSide}
        botSide={botSide}
        identities={identities}
        timerSeconds={timerSeconds}
        settings={settings}
        settingsOpen={settingsOpen}
        onSettingsOpenChange={setSettingsOpen}
      />

      <main className="bf__main" aria-label={t("Battlefield")} tabIndex={0}>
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
            active={(dragInput.drag ? dragInput.over : hoverLane) === lane.lane}
            committed={locked}
            selectedCardName={selectedCardName}
            onDeploy={onQueuePlay}
            onHover={setHoverLane}
            onInspectUnit={onInspectUnit}
            onInspectLocation={onInspectLocation}
            onUndoQueued={(instanceId) => {
              if (document.activeElement?.matches(`[data-testid="reserved-card-${CSS.escape(instanceId)}"]:focus-visible`)) {
                returnFocus.current = instanceId;
              }
              onRemovePlay(instanceId);
              setDropFeedback("");
            }}
            recentIds={recentIds}
          />
        ))}

        {view.phase !== "FINISHED" && <div key={view.turn} className="bf-turn-flash" aria-hidden="true">
          <span>{t("Turn") + " "} {view.turn}</span>
        </div>}

        <EffectNotification notification={spotlight ? null : notice} />

        {errorMessage ? (
          <div role="alert" className="bf-alert" data-testid="battle-error">
            <span className="bf-alert__text">{t(errorMessage)}</span>
            {onDismissError ? (
              <button
                type="button"
                className="bf-alert__close"
                aria-label={t("Dismiss error")}
                onClick={onDismissError}
              >
                <X aria-hidden="true" focusable="false" />
              </button>
            ) : null}
          </div>
        ) : null}
      </main>
      {spotlight && <AbilitySpotlight key={spotlight.focus.id} spotlight={spotlight} speed={speed}
        duration={frame?.cinematicDuration ?? 0} humanSide={humanSide} />}
      {motion && <CombatMotion frame={motion} speed={speed} />}

      <footer className="bf-dock" aria-label={t("Hand and match controls")}>
        <div className="bf-dock__status">
          <p
            className="bf-prompt"
            data-testid="battle-prompt"
            aria-live="polite"
          >
            {prompt}
          </p>
          <div className="bf-dock__tools">
            {editable && selectedDef && !dragInput.drag && <button type="button" className="bf-queue-btn bf-cancel-placement"
              onClick={() => onSelectCard(null)}>{t("Cancel placement")}</button>}
            {onOpenLog && <button type="button" className="bf-queue-btn bf-log-btn" onClick={onOpenLog}>{t("Combat log")}</button>}
            <button
            type="button"
            className="bf-queue-btn"
            data-testid="queue-summary"
            aria-haspopup="dialog"
            aria-expanded={queueOpen}
            aria-label={t("Plan: {cards} · {energy} Energy", { cards: queuedCards, energy: queuedCost })}
            onClick={() => setQueueOpen((open) => !open)}
          >
            <ListOrdered aria-hidden="true" focusable="false" />
            <span>
              {queuedCards}<span className="bf-queue-cost"> {t("· {energy} Energy", { energy: queuedCost })}</span>
            </span>
            </button>
          </div>
        </div>

        <div className="bf-dock__main">
          <div className="bf-dock__energy" data-energy-effect={frame?.events.some((event) =>
            event.actor === humanSide && event.type === "ENERGY_CHANGED" && Number(event.data?.bonus) > 0)}>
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
              onInspectCard={onInspectHandCard}
              onSelectCard={(id) => { setDropFeedback(""); onSelectCard(id); }}
              onPointerCard={(event, id, card) => { setDropFeedback(""); dragInput.begin(event, id, card); }}
              suppressInspect={dragInput.consumeClick}
              clearClickGuard={dragInput.clearClickGuard}
              lifted={dragInput.drag?.id}
            />
          </div>

          <div className="bf-dock__controls">
            <TurnControls
              waitingLabel={onlineStatus}
              canSkipResolution={canSkipResolution}
              onSync={onSync}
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
            side={humanSide}
            rules={view.rules}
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
      {dragInput.drag && <div ref={dragInput.preview} className="bf-card-drag" aria-hidden="true">
        <div data-faction={humanSide}>
          <CharacterCard {...dragInput.drag.card} disabled />
          <span>{dragInput.drag.card.energy} Energy · {energy.remaining - dragInput.drag.card.energy} left</span>
        </div>
      </div>}
    </div>
  );
}
