import { LocationCard } from "../cards";
import type { LaneIndex, PlayerView, PublicLane, Side } from "../../engine/types";
import type { LaneLegality, ReservedSlot } from "../../engine/planning";
import { describeLaneLead } from "../../utils/describe";
import { DeploymentZone } from "./DeploymentZone";
import { LocationScore } from "./LocationScore";
import {
  HIDDEN_LOCATION_CARD,
  locationCardData,
  revealedLocationDefinition,
} from "./battlefieldData";

interface BattlefieldLaneProps {
  view: PlayerView;
  lane: PublicLane;
  humanSide: Side;
  botSide: Side;
  /** Own queued/committed plays reserved in this lane (player side only). */
  reserved: ReservedSlot[];
  canTarget: boolean;
  legality: LaneLegality | null;
  active: boolean;
  committed: boolean;
  selectedCardName: string | null;
  onDeploy: (lane: LaneIndex) => void;
  onHover: (lane: LaneIndex | null) => void;
  onInspectUnit: (instanceId: string) => void;
  onInspectLocation: (lane: LaneIndex) => void;
  onOpenQueue: () => void;
  recentIds: ReadonlySet<string>;
}

/**
 * One lane column: opponent slots, the location with its two lane scores
 * (opponent above, player below), then the player's slots.
 */
export function BattlefieldLane({
  view,
  lane,
  humanSide,
  botSide,
  reserved,
  canTarget,
  legality,
  active,
  committed,
  selectedCardName,
  onDeploy,
  onHover,
  onInspectUnit,
  onInspectLocation,
  onOpenQueue,
  recentIds,
}: BattlefieldLaneProps) {
  const loc = lane.location;
  const locDef = revealedLocationDefinition(loc);
  const revealed = loc.revealed && locDef !== undefined;
  const locCard = revealed && locDef ? locationCardData(locDef) : HIDDEN_LOCATION_CARD;
  const locTitle = revealed && locDef ? locDef.name : "Concealed location";
  const lead = describeLaneLead(lane.scores.GUARDIAN, lane.scores.SHADOW);
  const leadSide = lead === "TIE" ? "none" : lead;

  return (
    <section
      className="bf-lane"
      data-testid={`lane-${lane.lane}`}
      data-lane={lane.lane}
      data-leading={leadSide}
      aria-label={`Lane ${lane.lane + 1}: ${locTitle}`}
    >
      <div className="bf-lane__zone bf-lane__zone--opponent">
        <DeploymentZone
          view={view}
          side={botSide}
          lane={lane.lane}
          role="opponent"
          reserved={[]}
          canTarget={false}
          legality={null}
          active={false}
          selectedCardName={null}
          committed={false}
          onDeploy={onDeploy}
          onHover={onHover}
          onInspectUnit={onInspectUnit}
          onOpenQueue={onOpenQueue}
          recentIds={recentIds}
        />
      </div>

      <div className="bf-lane__center">
        <LocationScore
          side={botSide}
          score={lane.scores[botSide]}
          lane={lane.lane}
          role="opponent"
          leading={leadSide === botSide}
        />

        <div className="bf-lane__location" data-leading={leadSide}>
          <LocationCard
            {...locCard}
            variant="battlefield"
            revealed={revealed}
            onSelect={revealed ? () => onInspectLocation(lane.lane) : undefined}
            actionLabel={revealed && locDef ? `Location details for ${locDef.name}` : undefined}
            testId={`location-${lane.lane}`}
          />
        </div>

        <LocationScore
          side={humanSide}
          score={lane.scores[humanSide]}
          lane={lane.lane}
          role="player"
          leading={leadSide === humanSide}
        />
      </div>

      <div className="bf-lane__zone bf-lane__zone--player">
        <DeploymentZone
          view={view}
          side={humanSide}
          lane={lane.lane}
          role="player"
          reserved={reserved}
          canTarget={canTarget}
          legality={legality}
          active={active}
          selectedCardName={selectedCardName}
          committed={committed}
          onDeploy={onDeploy}
          onHover={onHover}
          onInspectUnit={onInspectUnit}
          onOpenQueue={onOpenQueue}
          recentIds={recentIds}
        />
      </div>
    </section>
  );
}
