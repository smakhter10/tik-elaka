import { useText } from "../../i18n/useText";
import { useContext } from "react";
import { CombatPresentation } from "./combatPresentation";
import { gameplayArt } from "../../data/gameplayArt";
import { SIDE_LABEL } from "../../utils/describe";
import { LocationCard } from "../cards";
import type { LaneIndex, PlayerView, PublicLane, Side } from "../../engine/types";
import type { LaneLegality, ReservedSlot } from "../../engine/planning";
import { describeLaneLead } from "../../utils/describe";
import { DeploymentZone } from "./DeploymentZone";
import { LocationScore } from "./LocationScore";
import { locationSummary } from "./locationSummary";
import { useTouchHold } from "./useTouchHold";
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
  onUndoQueued: (instanceId: string) => void;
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
  onUndoQueued,
  recentIds,
}: BattlefieldLaneProps) {
  const t = useText();
  const { frame } = useContext(CombatPresentation);
  const touch = useTouchHold();
  const loc = lane.location;
  const locDef = revealedLocationDefinition(loc);
  const revealed = loc.revealed && locDef !== undefined;
  const locCard = revealed && locDef ? locationCardData(locDef) : HIDDEN_LOCATION_CARD;
  const locTitle = t(revealed && locDef ? locDef.name : "Concealed location");
  const canDeployHere = canTarget && legality?.legal === true;
  const inspect = revealed ? () => onInspectLocation(lane.lane) : undefined;
  const lead = describeLaneLead(lane.scores.GUARDIAN, lane.scores.SHADOW);
  const leadSide = lead === "TIE" ? "none" : lead;
  const basic = frame?.basic?.lane === lane.lane ? frame.basic : undefined;
  const pools = basic?.stage === "pools" || basic?.stage === "strike" ? basic.pools : [];
  const barriers = !view.rules && basic?.stage === "impact"
    ? frame?.events.filter((event) => event.type === "DAMAGE_PREVENTED") ?? [] : [];
  const changed = frame?.controlChanges?.includes(lane.lane) && frame.kind !== "Deployment";
  const ward = locDef?.handler === "TE-L08";
  const protectedLane = locDef?.handler === "TE-L09";
  const summary = locationSummary(loc, view.turn, view.phase === "FINISHED", t);

  return (
    <section
      className="bf-lane"
      data-testid={`lane-${lane.lane}`}
      data-lane={lane.lane}
      data-bf-drop-lane={lane.lane}
      data-drop-legal={canTarget ? String(legality?.legal === true) : undefined}
      data-location-trigger={!!locDef && frame?.events.some((event) =>
        event.type === "LOCATION_TRIGGERED" && event.data?.location === locDef.id)}
      data-leading={leadSide}
      data-combat-focus={basic ? "true" : undefined}
      data-final-control={view.phase === "FINISHED" ? view.result?.lanes[lane.lane]?.claimedBy : undefined}
      aria-label={t("Lane {lane}: {location}", { lane: lane.lane + 1, location: locTitle })}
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
          onUndoQueued={onUndoQueued}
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

        <div className="bf-lane__location" data-leading={leadSide} data-placement-target={canDeployHere || undefined}
          {...touch.handlers}
          onPointerDown={(event) => {
            if (event.target instanceof Element && event.target.closest("button.te-loc-card")) {
              touch.start(event, inspect);
            }
          }}>
          {changed && frame && <div key={`${frame.kind}-${frame.view.turn}-${lead}`}
            className="bf-control-notice" data-lead={lead} role="status">
            <span className="bf-control-pulse" aria-hidden="true" />
            {lead === "TIE" ? t("Tied") : t("{side} leads", { side: t(SIDE_LABEL[lead]) })}
          </div>}
          {(ward || protectedLane) && <img className="bf-location-status"
            alt={protectedLane ? t("Full HP damage immunity") :
              `Fortress Ward. Guardian ${loc.counters.GUARDIAN ? "spent" : "ready"}. Shadow ${loc.counters.SHADOW ? "spent" : "ready"}.`}
            src={gameplayArt("icons/abilities/protection-icon.webp")}
            data-spent={ward && !!loc.counters.GUARDIAN && !!loc.counters.SHADOW} />}
          {pools.length > 0 && <div className="bf-pools" aria-label={t("Basic attack pools")} data-testid="basic-attack-pools">
            {pools.map((event) => event.actor && (
              <span key={event.id} data-side={event.actor}>{t(SIDE_LABEL[event.actor])} {String(event.data?.amount)} {" " + t("ATK")}</span>
            ))}
          </div>}
          {basic?.stage === "strike" && <div className="bf-strikes" aria-hidden="true">
            {pools.map((event) => event.actor && Number(event.data?.amount) > 0 && <i key={event.id} data-side={event.actor}
              data-direction={event.actor === humanSide ? "up" : "down"} />)}
          </div>}
          {barriers.length > 0 && <div className="bf-pools bf-pools--protection" role="status">
            {barriers.map((event) => {
              const side = event.data?.defenderSide;
              const prevented = (event.before ?? 0) - (event.after ?? 0);
              if (side !== "GUARDIAN" && side !== "SHADOW") return null;
              return <span key={event.id}>
                {t(SIDE_LABEL[side])} {event.after === 0 ? `blocked ${prevented}` : `ward · −${prevented}`}
              </span>;
            })}
          </div>}
          <LocationCard
            {...locCard}
            variant="battlefield"
            className={frame?.events.some((event) => event.type === "LOCATION_REVEALED" && event.data?.lane === lane.lane) ? "bf-revealing" : undefined}
            revealed={revealed}
            summary={summary}
            onSelect={canDeployHere || inspect ? (event) => {
              if (touch.activation(event) === "ignore") return;
              if (canDeployHere) onDeploy(lane.lane);
              else inspect?.();
            } : undefined}
            actionLabel={canDeployHere ? t("Deploy {card} at {location}", { card: t(selectedCardName ?? "Echo"), location: locTitle }) :
              revealed ? t("Location details for {location}", { location: locTitle }) : undefined}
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
          onUndoQueued={onUndoQueued}
          recentIds={recentIds}
        />
      </div>
    </section>
  );
}
