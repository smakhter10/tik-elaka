import { useText } from "../i18n/useText";
import type { ReactNode } from "react";
import type { LaneIndex, PublicLane, PublicUnit, Side } from "../engine/types";
import { getCardDefinition, getLocationDefinition } from "../data/index";
import { SIDE_LABEL, describeLaneLead } from "../utils/describe";
import { UnitChip } from "./UnitChip";

export interface GhostCard {
  instanceId: string;
  definitionId: string;
}

interface LaneColumnProps {
  lane: PublicLane;
  humanSide: Side;
  botSide: Side;
  /** Own queued or committed cards heading to this lane. */
  ghosts: GhostCard[];
  ghostKind: "queued" | "committed";
  /** A hand card is selected and the human can choose a destination. */
  canTarget: boolean;
  /** Definition of the selected hand card (shown as a destination preview on hover). */
  previewDefinitionId: string | null;
  hovered: boolean;
  onHover: (lane: LaneIndex | null) => void;
  onDeploy: (lane: LaneIndex) => void;
  onInspectUnit: (unit: PublicUnit) => void;
  onInspectLocation: (lane: LaneIndex) => void;
  recentIds: ReadonlySet<string>;
}

function GhostChip({
  card,
  kind,
}: {
  card: GhostCard;
  kind: "queued" | "committed" | "preview";
}) {
  const t = useText();
  const def = getCardDefinition(card.definitionId);
  const tag = kind === "queued" ? "Queued" : kind === "committed" ? "Committed" : "Deploy here";
  return (
    <div
      data-testid={kind === "preview" ? "ghost-preview" : `ghost-${card.instanceId}`}
      className={`flex h-full min-h-[58px] flex-col justify-between gap-1 rounded-lg border-2 border-dashed px-1.5 py-1 ${
        kind === "preview"
          ? "border-amber-600 bg-amber-100/90 text-amber-950"
          : "border-amber-500/80 bg-amber-50/80 text-amber-950"
      }`}
      aria-label={`${tag}: ${def?.name ?? "Echo"}`}
    >
      <span className="flex min-w-0 items-center gap-1">
        {def ? (
          <span className="shrink-0 rounded bg-amber-700 px-1 text-[10px] font-bold leading-4 text-white">
            {def.energy}
          </span>
        ) : null}
        <span className="truncate text-[11px] font-bold leading-4 sm:text-xs">
          {def?.name ?? t("Echo")}
        </span>
      </span>
      <span className="text-[10px] font-semibold uppercase tracking-wide text-amber-800">
        {tag}
      </span>
    </div>
  );
}

export function LaneColumn({
  lane,
  humanSide,
  botSide,
  ghosts,
  ghostKind,
  canTarget,
  previewDefinitionId,
  hovered,
  onHover,
  onDeploy,
  onInspectUnit,
  onInspectLocation,
  recentIds,
}: LaneColumnProps) {
  const t = useText();
  const loc = lane.location;
  const locDef = loc.revealed && loc.definitionId ? getLocationDefinition(loc.definitionId) : undefined;
  const locTitle = locDef ? locDef.name : "Concealed location";
  const lead = describeLaneLead(lane.scores.GUARDIAN, lane.scores.SHADOW);
  const targetActive = canTarget && hovered;

  const previewGhost: GhostCard | null =
    canTarget && hovered && previewDefinitionId
      ? { instanceId: "__preview__", definitionId: previewDefinitionId }
      : null;

  function renderSide(side: Side, sideGhosts: GhostCard[], preview: GhostCard | null): ReactNode[] {
    const units = lane.units[side];
    const pending = [...sideGhosts];
    const cells: ReactNode[] = [];
    for (let i = 0; i < 4; i++) {
      const unit = units[i] ?? null;
      if (unit) {
        cells.push(
          <UnitChip
            key={unit.instanceId}
            unit={unit}
            side={side}
            recent={recentIds.has(unit.instanceId)}
            onInspect={onInspectUnit}
          />,
        );
        continue;
      }
      const ghost = pending.shift();
      if (ghost) {
        cells.push(<GhostChip key={`ghost-${ghost.instanceId}`} card={ghost} kind={ghostKind} />);
        continue;
      }
      if (preview) {
        cells.push(<GhostChip key="ghost-preview" card={preview} kind="preview" />);
        preview = null;
        continue;
      }
      cells.push(
        <div
          key={`empty-${side}-${i}`}
          className="min-h-[58px] rounded-lg border border-dashed border-stone-300 bg-stone-50/70"
          data-testid={`slot-${side}-${lane.lane}-${i}`}
        >
          <span className="sr-only">{t("Empty slot")}</span>
        </div>,
      );
    }
    for (const ghost of pending) {
      cells.push(<GhostChip key={`ghost-${ghost.instanceId}`} card={ghost} kind={ghostKind} />);
    }
    if (preview) {
      cells.push(<GhostChip key="ghost-preview" card={preview} kind="preview" />);
    }
    return cells;
  }

  return (
    <section
      aria-label={`Lane ${lane.lane + 1}: ${locTitle}`}
      data-testid={`lane-${lane.lane}`}
      onMouseEnter={() => onHover(lane.lane)}
      onMouseLeave={() => onHover(null)}
      onClick={(e) => {
        if (!canTarget) return;
        const target = e.target as HTMLElement;
        if (target.closest("button")) return;
        onDeploy(lane.lane);
      }}
      className={`panel flex flex-col gap-2.5 p-3 transition-shadow ${
        targetActive ? "cursor-pointer shadow-md ring-2 ring-amber-500" : ""
      } ${canTarget ? "cursor-pointer" : ""}`}
    >
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
            {t("Lane") + " "} {lane.lane + 1}
          </p>
          <h2 className="truncate text-base font-extrabold text-stone-900">
            {locDef ? locDef.name : t("Concealed location")}
          </h2>
        </div>
        {loc.revealed ? (
          <button
            type="button"
            className="btn btn-secondary btn-sm shrink-0"
            onClick={(e) => {
              e.stopPropagation();
              onInspectLocation(lane.lane);
            }}
            aria-label={`Location details for ${locTitle}`}
          >
            {t("Details")}
          </button>
        ) : (
          <span className="badge shrink-0 bg-stone-200 text-stone-600">{t("Hidden")}</span>
        )}
      </header>

      {locDef ? (
        <p className="text-xs leading-snug text-stone-600">
          <span className="font-semibold text-stone-800">{locDef.abilityName}.</span>{" "}
          {locDef.description}
        </p>
      ) : (
        <p className="text-xs leading-snug text-stone-500">
          {t("Its name and effects stay hidden until revealed. You can still play and move Echoes here.")}
        </p>
      )}

      <div className="flex items-center justify-between rounded-lg bg-stone-100 px-2 py-1.5 text-xs font-bold">
        <span className="text-emerald-800">
          <span className="sr-only">Guardian score: </span>
          <span aria-hidden="true">G </span>
          <span data-testid={`lane-score-GUARDIAN-${lane.lane}`}>{lane.scores.GUARDIAN}</span>
        </span>
        <span className="text-[11px] font-semibold uppercase tracking-wide text-stone-500">
          {lead === "TIE" ? t("Tied") : `${t(SIDE_LABEL[lead])} leads`}
        </span>
        <span className="text-violet-800">
          <span className="sr-only">Shadow score: </span>
          <span aria-hidden="true">S </span>
          <span data-testid={`lane-score-SHADOW-${lane.lane}`}>{lane.scores.SHADOW}</span>
        </span>
      </div>

      <div>
        <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-stone-500">
          {t(SIDE_LABEL[botSide])} <span className="font-medium normal-case">{t("(opponent)")}</span>
        </p>
        <div className="grid grid-cols-4 gap-1.5">{renderSide(botSide, [], null)}</div>
      </div>

      <div>
        <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-stone-500">
          {t(SIDE_LABEL[humanSide])} <span className="font-medium normal-case">{t("(you)")}</span>
        </p>
        <div className="grid grid-cols-4 gap-1.5">
          {renderSide(humanSide, ghosts, previewGhost)}
        </div>
      </div>

      <button
        type="button"
        data-testid={`deploy-lane-${lane.lane}`}
        disabled={!canTarget}
        onClick={(e) => {
          e.stopPropagation();
          onDeploy(lane.lane);
        }}
        className={`btn w-full ${canTarget ? "btn-primary" : "btn-secondary"}`}
      >
        {canTarget
          ? `Deploy selected card in Lane ${lane.lane + 1}`
          : `Lane ${lane.lane + 1} destination`}
      </button>
    </section>
  );
}
