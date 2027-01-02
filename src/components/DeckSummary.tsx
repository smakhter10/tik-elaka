import { useText } from "../i18n/useText";
import { getFactionCardDefinition } from "../data/combatV3";
import type { Side } from "../engine/types";

export function DeckSummary({ cards, showCount = true, side = "GUARDIAN", rules }: {
  cards: readonly string[]; showCount?: boolean; side?: Side; rules?: "V3";
}) {
  const t = useText();
  const costs = [0, 0, 0, 0, 0, 0];
  let energy = 0;
  let validCards = 0;
  for (const id of cards) {
    const cost = getFactionCardDefinition(id, side, rules)?.energy;
    if (cost === undefined) continue;
    energy += cost;
    validCards++;
    costs[cost - 1] = (costs[cost - 1] ?? 0) + 1;
  }
  return (
    <div className="te-deck-summary">
      {(showCount || rules) && <p>{showCount && `${cards.length}/12 Echoes`}
        {validCards > 0 && <span>{showCount && " · "}{t("Avg. Energy") + " "} {(energy / validCards).toFixed(1)}</span>}</p>}
      <ol aria-label={t("Energy distribution")} className="te-energy-curve">
        {costs.map((count, index) => (
          <li key={index} aria-label={`${count} Echoes at Energy ${index + 1}`}>
            <span className="te-energy-curve__bar" style={{ height: `${Math.min(100, 10 + count * 15)}%` }} />
            <strong>{count}</strong><small>{index + 1}E</small>
          </li>
        ))}
      </ol>
    </div>
  );
}
