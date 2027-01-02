import { useText } from "../../i18n/useText";
import { useContext } from "react";
import { CombatPresentation } from "./combatPresentation";
import { gameplayArt } from "../../data/gameplayArt";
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
  const t = useText();
  const { frame } = useContext(CombatPresentation);
  const bonus = frame?.events.find((e) => e.type === "ENERGY_CHANGED" && e.actor === side)?.data?.bonus;
  return (
    <div className="bf-energy" data-side={side} data-testid="energy-medallion">
      <div
        className="bf-energy__disc"
        role="img"
        aria-label={`Energy: ${remaining} of ${budget} remaining`}
      >
        <img className="bf-energy__bolt" src={gameplayArt("icons/energy-icon.webp")} alt="" />
        <span className="bf-energy__readout" aria-hidden="true" data-testid="energy-indicator">
          <span key={remaining} className="bf-energy__remaining" data-low={remaining === 0 ? "true" : "false"}>
            {remaining}
          </span>
          <span className="bf-energy__budget"> / {budget}</span>
        </span>
        <span className="bf-energy__caption" aria-hidden="true">
          {t("Energy")}
        </span>
      </div>
      {typeof bonus === "number" && bonus > 0 && <span className="bf-energy-bonus">+{bonus} bonus</span>}
      {spent > 0 ? (
        <span className="bf-energy__spent" aria-hidden="true">
          {spent} planned
        </span>
      ) : null}
    </div>
  );
}
