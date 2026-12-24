/**
 * DEV-ONLY preview shell for the Between the Realms battlefield.
 *
 * This entry is built separately as /battlefield-preview.html and is never
 * imported by the production app (src/App.tsx / src/main.tsx). It renders the
 * same presentational <Battlefield /> against hand-built mock PlayerViews from
 * previewData.ts so every visual state (including 24-slot and long-name stress
 * cases) can be reviewed without reaching them in a real match. Local handlers
 * below only mutate the mock copy in component state; the real engine and
 * store are not touched.
 */
import { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import type { LaneIndex, PlayerView, Side } from "../../engine/types";
import {
  getLaneLegality,
  planCost,
  planningEnergy,
  type PlanEntry,
} from "../../engine/planning";
import type { InspectorTarget } from "../../store/useAppStore";
import { CardDetailModal } from "../cards";
import { Battlefield } from "./Battlefield";
import { InspectorModal } from "./InspectorModal";
import { cardDataForDefinitionId } from "./battlefieldData";
import type { BattlefieldSettings } from "./SettingsMenu";
import type { EffectNotificationData } from "./EffectNotification";
import {
  PREVIEW_SCENARIOS,
  buildPreviewState,
  type PreviewScenarioId,
} from "./previewData";
import "./preview.css";

function parseScenario(value: string | null): PreviewScenarioId {
  const match = PREVIEW_SCENARIOS.find((scenario) => scenario.id === value);
  return match ? match.id : "empty-t1";
}

function parseSide(value: string | null): Side {
  return value === "SHADOW" ? "SHADOW" : "GUARDIAN";
}

interface PreviewStageProps {
  scenarioId: PreviewScenarioId;
  humanSide: Side;
}

function PreviewStage({ scenarioId, humanSide }: PreviewStageProps) {
  const initial = useMemo(
    () => buildPreviewState(scenarioId, humanSide),
    [scenarioId, humanSide],
  );
  const [view, setView] = useState<PlayerView>(initial.view);
  const [plan, setPlan] = useState<PlanEntry[]>(initial.plan);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(initial.selectedCardId);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [inspector, setInspector] = useState<InspectorTarget | null>(null);
  const [inspectCardDefId, setInspectCardDefId] = useState<string | null>(null);
  const [timerEnabled, setTimerEnabled] = useState(false);
  const [mirrorDeck, setMirrorDeck] = useState(false);
  const [notice, setNotice] = useState<EffectNotificationData | null>(
    initial.notice
      ? { id: 1, message: initial.notice.message, side: initial.notice.side }
      : null,
  );
  const recentIds = useMemo(() => new Set(initial.recentIds), [initial]);

  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(null), 4200);
    return () => window.clearTimeout(id);
  }, [notice]);

  const editable = view.phase === "PLAN" && !view.locked[humanSide];
  const energy = planningEnergy(view, plan);

  const selectCard = (instanceId: string | null) => {
    if (!editable) return;
    setErrorMessage(null);
    setSelectedCardId((current) => (current === instanceId ? null : instanceId));
  };

  const queuePlay = (lane: LaneIndex) => {
    if (!editable || !selectedCardId) return;
    const card = view.hand.find((item) => item.instanceId === selectedCardId);
    if (!card) return;
    const legality = getLaneLegality(view, plan, selectedCardId)[lane];
    if (!legality.legal) {
      setErrorMessage(legality.reason ?? "Illegal destination");
      return;
    }
    setPlan((prev) => [
      ...prev,
      { cardInstanceId: card.instanceId, lane, definitionId: card.definitionId },
    ]);
    setSelectedCardId(null);
    setErrorMessage(null);
  };

  const removePlay = (instanceId: string) => {
    if (!editable) return;
    setPlan((prev) => prev.filter((item) => item.cardInstanceId !== instanceId));
    setErrorMessage(null);
  };

  const reorderPlay = (instanceId: string, direction: -1 | 1) => {
    if (!editable) return;
    setPlan((prev) => {
      const index = prev.findIndex((item) => item.cardInstanceId === instanceId);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(index, 1);
      if (item) next.splice(target, 0, item);
      return next;
    });
  };

  const clearPlan = () => {
    if (!editable) return;
    setPlan([]);
    setErrorMessage(null);
  };

  const commitPlan = (items: PlanEntry[]) => {
    if (!editable) return;
    const before = planningEnergy(view, plan);
    setView((prev) => ({
      ...prev,
      energy: { ...prev.energy, [humanSide]: before.remaining },
      locked: { ...prev.locked, [humanSide]: true },
      pendingCount: { ...prev.pendingCount, [humanSide]: items.length },
      ownQueue: items.map((item) => ({
        cardInstanceId: item.cardInstanceId,
        lane: item.lane,
      })),
    }));
    setPlan(items);
    setSelectedCardId(null);
    setErrorMessage(null);
  };

  const passTurn = () => {
    if (!editable) return;
    commitPlan([]);
  };

  const inspectUnit = (instanceId: string) => {
    setInspector({ kind: "unit", instanceId });
  };

  const inspectLocation = (lane: LaneIndex) => {
    const location = view.lanes[lane].location;
    if (!location.revealed || !location.definitionId) return;
    setInspector({ kind: "location", lane });
  };

  const settings: BattlefieldSettings = {
    timerEnabled,
    mirrorDeck,
    onToggleTimer: () => setTimerEnabled((value) => !value),
    onToggleMirrorDeck: () => setMirrorDeck((value) => !value),
  };

  const inspectCard = inspectCardDefId
    ? cardDataForDefinitionId(inspectCardDefId, humanSide)
    : null;

  return (
    <>
      <Battlefield
        view={view}
        humanSide={humanSide}
        plan={plan}
        selectedCardId={selectedCardId}
        recentIds={recentIds}
        timerSeconds={timerEnabled && editable ? 25 : null}
        notice={notice}
        errorMessage={errorMessage}
        settings={settings}
        onSelectCard={selectCard}
        onQueuePlay={queuePlay}
        onRemovePlay={removePlay}
        onReorderPlay={reorderPlay}
        onClearPlan={clearPlan}
        onPassTurn={passTurn}
        onLockPlan={() => commitPlan(plan)}
        onConcedeRequest={() =>
          setErrorMessage("Concede confirmation is wired in the real match screen.")
        }
        onSkipResolution={() => undefined}
        onInspectUnit={inspectUnit}
        onInspectLocation={inspectLocation}
        onInspectHandCard={(definitionId) => setInspectCardDefId(definitionId)}
        onDismissError={() => setErrorMessage(null)}
      />

      {inspector && inspector.kind !== "card" ? (
        <InspectorModal target={inspector} view={view} onClose={() => setInspector(null)} />
      ) : null}

      {inspectCard ? (
        <CardDetailModal card={inspectCard} onClose={() => setInspectCardDefId(null)} />
      ) : null}

      <span className="bp-hidden" data-testid="preview-queued-cost" aria-hidden="true">
        {planCost(plan)}:{energy.remaining}
      </span>
    </>
  );
}

export function BattlefieldPreview() {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const [scenarioId, setScenarioId] = useState<PreviewScenarioId>(() =>
    parseScenario(params.get("scenario")),
  );
  const [humanSide, setHumanSide] = useState<Side>(() => parseSide(params.get("side")));
  const [controlsVisible, setControlsVisible] = useState(() => params.get("controls") !== "0");
  const [panelOpen, setPanelOpen] = useState(false);
  const activeMeta = PREVIEW_SCENARIOS.find((scenario) => scenario.id === scenarioId);

  return (
    <div className="bp">
      <PreviewStage
        key={`${scenarioId}:${humanSide}`}
        scenarioId={scenarioId}
        humanSide={humanSide}
      />

      {controlsVisible ? (
        <>
          <button
            type="button"
            className="bp-toggle"
            data-testid="preview-toggle"
            aria-haspopup="dialog"
            aria-expanded={panelOpen}
            onClick={() => setPanelOpen((open) => !open)}
          >
            Preview · {activeMeta?.label ?? scenarioId}
          </button>

          {panelOpen ? (
            <div
              className="bp-panel"
              role="dialog"
              aria-label="Battlefield preview controls"
              data-testid="preview-panel"
            >
              <div className="bp-panel__head">
                <div>
                  <p className="bp-panel__eyebrow">Dev only</p>
                  <h2 className="bp-panel__title">Battlefield preview</h2>
                </div>
                <button
                  type="button"
                  className="bp-panel__close"
                  aria-label="Close preview controls"
                  data-testid="preview-close"
                  onClick={() => setPanelOpen(false)}
                >
                  <X aria-hidden="true" focusable="false" />
                </button>
              </div>

              <p className="bp-panel__note">
                Mock PlayerView states rendered through the real Battlefield. Never shipped in the
                production game.
              </p>

              <p className="bp-panel__label">Scenario</p>
              <div className="bp-panel__grid">
                {PREVIEW_SCENARIOS.map((scenario) => (
                  <button
                    key={scenario.id}
                    type="button"
                    className="bp-panel__scenario"
                    data-testid={`preview-scenario-${scenario.id}`}
                    aria-pressed={scenario.id === scenarioId}
                    onClick={() => setScenarioId(scenario.id)}
                  >
                    {scenario.label}
                  </button>
                ))}
              </div>

              <p className="bp-panel__label">Player faction</p>
              <div className="bp-panel__sides" role="group" aria-label="Player faction">
                {(["GUARDIAN", "SHADOW"] as const).map((side) => (
                  <button
                    key={side}
                    type="button"
                    className="bp-panel__side"
                    data-side={side}
                    data-testid={`preview-side-${side}`}
                    aria-pressed={side === humanSide}
                    onClick={() => setHumanSide(side)}
                  >
                    {side === "GUARDIAN" ? "Guardian (Alokjoti)" : "Shadow (Chayabahini)"}
                  </button>
                ))}
              </div>

              <p className="bp-panel__hint">
                Select a hand card, then a glowing lane. Lock Turn, Undo, the queue popover,
                settings, and inspectors are interactive against the mock state.
              </p>

              <button
                type="button"
                className="bp-panel__hide"
                data-testid="preview-hide-controls"
                onClick={() => {
                  setControlsVisible(false);
                  setPanelOpen(false);
                }}
              >
                Hide controls (clean view)
              </button>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
