import { CharacterCard } from "../cards";
import type { LaneIndex, PlayerView, Side } from "../../engine/types";
import type { LaneLegality, ReservedSlot } from "../../engine/planning";
import { cardDataForDefinitionId, cardDataForUnit } from "./battlefieldData";

interface DeploymentZoneProps {
  view: PlayerView;
  side: Side;
  lane: LaneIndex;
  role: "opponent" | "player";
  /** Own queued/committed plays reserved in this lane (player side only). */
  reserved: ReservedSlot[];
  /** Plan is editable and a hand card is selected. */
  canTarget: boolean;
  /** Legality for the selected card in this lane (player side only). */
  legality: LaneLegality | null;
  /** True while this zone is hovered/focused as a legal destination. */
  active: boolean;
  selectedCardName: string | null;
  /** Locked plan plays are "committed" instead of "queued". */
  committed: boolean;
  onDeploy: (lane: LaneIndex) => void;
  onHover: (lane: LaneIndex | null) => void;
  onInspectUnit: (instanceId: string) => void;
  onOpenQueue: () => void;
  recentIds: ReadonlySet<string>;
}

/**
 * One side's four fixed logical slots in one lane. Empty slots keep their
 * space in the layout without drawing permanent frames; queued/committed
 * plays appear in the exact physical slot they will deploy into.
 */
export function DeploymentZone({
  view,
  side,
  lane,
  role,
  reserved,
  canTarget,
  legality,
  active,
  selectedCardName,
  committed,
  onDeploy,
  onHover,
  onInspectUnit,
  onOpenQueue,
  recentIds,
}: DeploymentZoneProps) {
  const units = view.lanes[lane].units[side];
  const isPlayer = role === "player";
  const legal = isPlayer && canTarget && legality !== null && legality.legal;
  const illegal = isPlayer && canTarget && legality !== null && !legality.legal;

  const reservedBySlot = new Map<number, ReservedSlot>();
  for (const entry of reserved) reservedBySlot.set(entry.slot, entry);

  const freeSlots: number[] = [];
  for (let slot = 0; slot < 4; slot++) {
    if (!units[slot] && !reservedBySlot.has(slot)) freeSlots.push(slot);
  }
  const nextFreeSlot = freeSlots[0];

  const zoneClass = [
    "bf-zone",
    `bf-zone--${role}`,
    legal ? "bf-zone--legal" : "",
    illegal ? "bf-zone--illegal" : "",
    legal && active ? "bf-zone--active" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      className={zoneClass}
      data-side={side}
      data-role={role}
      data-lane={lane}
    >
      <div className="bf-zone__grid">
        {[0, 1, 2, 3].map((slot) => {
          const unit = units[slot] ?? null;
          if (unit) {
            const data = cardDataForUnit(unit);
            const recent = recentIds.has(unit.instanceId);
            return (
              <div
                key={unit.instanceId}
                className={`bf-slot bf-slot--unit${recent ? " bf-slot--recent" : ""}`}
                data-side={side}
                data-slot={slot}
              >
                <CharacterCard
                  {...data}
                  variant="battlefield"
                  onSelect={() => onInspectUnit(unit.instanceId)}
                  testId={`unit-${unit.instanceId}`}
                />
              </div>
            );
          }

          const reservation = reservedBySlot.get(slot);
          if (reservation) {
            const data = cardDataForDefinitionId(
              reservation.item.definitionId,
              side,
            );
            if (data) {
              return (
                <div
                  key={`reserved-${reservation.item.cardInstanceId}`}
                  className="bf-slot bf-slot--reserved"
                  data-side={side}
                  data-slot={slot}
                  data-committed={committed ? "true" : "false"}
                  data-testid={`reserved-${reservation.item.cardInstanceId}`}
                >
                  <CharacterCard
                    {...data}
                    variant="battlefield"
                    className="bf-reserved-card"
                    onSelect={onOpenQueue}
                    testId={`reserved-card-${reservation.item.cardInstanceId}`}
                  />
                  <span
                    className="bf-slot__order"
                    aria-hidden="true"
                    data-testid={`reserved-order-${reservation.item.cardInstanceId}`}
                  >
                    {reservation.order}
                  </span>
                  <span className="bf-slot__state">
                    {committed ? "Committed" : "Queued"} play {reservation.order}
                  </span>
                </div>
              );
            }
          }

          const isOpen = legal;
          const isNext = isOpen && slot === nextFreeSlot;
          return (
            <div
              key={`empty-${side}-${lane}-${slot}`}
              className={`bf-slot bf-slot--empty${isOpen ? " bf-slot--open" : ""}${
                isNext ? " bf-slot--next" : ""
              }`}
              data-side={side}
              data-slot={slot}
              data-testid={`slot-${side}-${lane}-${slot}`}
              aria-hidden="true"
            >
              {isNext ? <span className="bf-slot__plus">+</span> : null}
            </div>
          );
        })}
      </div>

      {isPlayer ? (
        <>
          <button
            type="button"
            className="bf-deploy"
            data-testid={`deploy-lane-${lane}`}
            disabled={!legal}
            aria-label={
              legal
                ? `Deploy ${selectedCardName ?? "selected card"} to lane ${lane + 1}`
                : `Lane ${lane + 1} destination unavailable`
            }
            onClick={() => onDeploy(lane)}
            onMouseEnter={() => onHover(lane)}
            onMouseLeave={() => onHover(null)}
            onFocus={() => onHover(lane)}
            onBlur={() => onHover(null)}
          >
            <span className="bf-deploy__glow" aria-hidden="true" />
          </button>
          {illegal && legality?.reason ? (
            <span className="bf-zone__reason" aria-hidden="true">
              {legality.reason}
            </span>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
