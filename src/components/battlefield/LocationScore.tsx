import type { LaneIndex, Side } from "../../engine/types";
import { SIDE_LABEL } from "../../utils/describe";
import { FactionEmblem } from "./FactionEmblem";

interface LocationScoreProps {
  side: Side;
  score: number;
  lane: LaneIndex;
  role: "opponent" | "player";
  /** True only while this side strictly leads the lane (temporary, never "claimed"). */
  leading: boolean;
}

/**
 * Compact lane score chip placed immediately above (opponent) or below
 * (player) the location card. Faction colour and emblem identify the side;
 * the leading side gets a subtle glow that disappears when the score changes.
 */
export function LocationScore({ side, score, lane, role, leading }: LocationScoreProps) {
  return (
    <div
      className="bf-score"
      data-side={side}
      data-role={role}
      data-leading={leading ? "true" : "false"}
      data-testid={`lane-score-${side}-${lane}`}
      role="group"
      aria-label={`${SIDE_LABEL[side]} · ${role === "player" ? "You" : "Opponent"} · ${score} HP${leading ? " · Leading" : ""}`}
    >
      <FactionEmblem side={side} className="bf-score__emblem" />
      <span key={score} className="bf-score__value">
        {score}
      </span>
      {leading && <span className="bf-score__lead" aria-hidden="true">◆</span>}
    </div>
  );
}
