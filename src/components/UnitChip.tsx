import { useText } from "../i18n/useText";
import type { PublicUnit, Side } from "../engine/types";
import { getCardDefinition } from "../data/index";
import { SIDE_LABEL } from "../utils/describe";

const SIDE_CHIP: Record<Side, string> = {
  GUARDIAN:
    "border-emerald-700/40 bg-emerald-50 text-emerald-950 hover:border-emerald-700",
  SHADOW:
    "border-violet-700/40 bg-violet-50 text-violet-950 hover:border-violet-700",
};

interface UnitChipProps {
  unit: PublicUnit;
  side: Side;
  recent?: boolean;
  onInspect: (unit: PublicUnit) => void;
}

/** A deployed Echo on the board. Click/tap to inspect its full details. */
export function UnitChip({ unit, side, recent, onInspect }: UnitChipProps) {
  const t = useText();
  const def = unit.definitionId ? getCardDefinition(unit.definitionId) : undefined;
  const name = def?.name ?? "Blank Echo";
  const buffed = def ? unit.attack > def.attack : false;
  const weakened = def ? unit.attack < def.attack : false;
  const wounded = unit.hp < unit.maxHp;
  const label = `${name}, ${t(SIDE_LABEL[side])}: ${unit.attack} Attack, ${unit.hp} of ${unit.maxHp} HP${
    def ? `, cost ${def.energy}` : ", blank Echo token"
  }. Inspect.`;

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onInspect(unit);
      }}
      aria-label={label}
      data-testid={`unit-${unit.instanceId}`}
      data-power={unit.attack}
      data-hp={unit.hp}
      className={`flex h-full min-h-[58px] w-full flex-col justify-between gap-1 rounded-lg border-2 px-1.5 py-1 text-left shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
        SIDE_CHIP[side]
      } ${recent ? "te-recent" : ""}`}
    >
      <span className="flex min-w-0 items-center gap-1">
        {def ? (
          <span
            className="shrink-0 rounded bg-stone-900/85 px-1 text-[10px] font-bold leading-4 text-white"
            aria-hidden="true"
          >
            {def.energy}
          </span>
        ) : (
          <span
            className="shrink-0 rounded bg-stone-500 px-1 text-[10px] font-bold leading-4 text-white"
            aria-hidden="true"
          >
            {t("Echo")}
          </span>
        )}
        <span className="truncate text-[11px] font-bold leading-4 sm:text-xs">{name}</span>
      </span>
      <span className="flex items-baseline justify-between gap-1 text-[11px] font-semibold sm:text-xs">
        <span
          className={buffed ? "text-emerald-700" : weakened ? "text-red-700" : ""}
          data-testid={`unit-${unit.instanceId}-power`}
        >
          <span aria-hidden="true">⚔ </span>
          {unit.attack}
          <span className="sr-only"> {" " + t("Attack")}</span>
        </span>
        <span className={wounded ? "text-red-700" : ""} data-testid={`unit-${unit.instanceId}-hp`}>
          <span aria-hidden="true">♥ </span>
          {unit.hp}/{unit.maxHp}
          <span className="sr-only"> {" " + t("HP")}</span>
        </span>
      </span>
    </button>
  );
}
