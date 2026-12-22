import { Zap } from "lucide-react";
import type { Side } from "../../engine/types";

interface EnergyIndicatorProps {
  /** Planning Energy left after queued plays. */
  remaining: number;
  /** Turn Energy budget. */
  budget: number;
  /** Energy already committed to the current (editable) plan. */
  spent: number;
  side: Side;
}

/**
 * Prominent circular Energy medallion: deep royal-blue disc, golden lightning,
 * large white numeral, cream-gold ornamental border and a restrained glow.
 * Shows available planning Energy vs. the turn budget (e.g. 4 / 4).
 */
export function EnergyIndicator({ remaining, budget, spent, side }: EnergyIndicatorProps) {
  return (
    <div className="bf-energy" data-side={side} data-testid="energy-medallion">
      <div
        className="bf-energy__disc"
        role="img"
        aria-label={`Energy: ${remaining} of ${budget} remaining`}
      >
        <Zap className="bf-energy__bolt" aria-hidden="true" focusable="false" />
        <span className="bf-energy__readout" aria-hidden="true" data-testid="energy-indicator">
          <span key={remaining} className="bf-energy__remaining" data-low={remaining === 0 ? "true" : "false"}>
            {remaining}
          </span>
          <span className="bf-energy__budget"> / {budget}</span>
        </span>
        <span className="bf-energy__caption" aria-hidden="true">
          Energy
        </span>
      </div>
      {spent > 0 ? (
        <span className="bf-energy__spent" aria-hidden="true">
          {spent} planned
        </span>
      ) : null}
    </div>
  );
}
