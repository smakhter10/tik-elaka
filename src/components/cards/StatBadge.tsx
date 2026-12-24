import { gameplayArt } from "../../data/gameplayArt";
import "./cards.css";

export type StatBadgeKind = "energy" | "power" | "hp";

export type StatBadgeEffect = "damage" | "heal" | "power-up" | "power-down" | null;

const KIND_META: Record<StatBadgeKind, { label: string }> = {
  energy: { label: "Energy" },
  // Kind key "power" is kept for CSS/test-id compatibility; the visible label is Attack.
  power: { label: "Attack" },
  hp: { label: "Health" },
};

export interface StatBadgeProps {
  kind: StatBadgeKind;
  value: number;
  /** Optional maximum (shown as "value/max", used for HP in expanded views). */
  max?: number;
  size?: "sm" | "md" | "lg";
  /** One-shot feedback animation (plays when the badge mounts / re-keys). */
  effect?: StatBadgeEffect;
  /** Accessible label prefix override ("Energy", "Attack", "Health"). */
  label?: string;
  className?: string;
  title?: string;
}

/**
 * Compact pill for the three core card stats.
 * Sizing is driven by CSS custom properties so the same component can live on
 * a compact card, inside a modal, or anywhere else in the UI.
 */
export function StatBadge({
  kind,
  value,
  max,
  size = "md",
  effect = null,
  label,
  className,
  title,
}: StatBadgeProps) {
  const meta = KIND_META[kind];
  const name = label ?? meta.label;
  const accessibleText = max != null ? `${name} ${value} of ${max}` : `${name} ${value}`;
  const digitCount = String(Math.abs(Math.trunc(value))).length;

  const classes = [
    "te-stat-badge",
    `te-stat-badge--${kind}`,
    size !== "md" ? `te-stat-badge--${size}` : null,
    effect ? `te-stat-badge--fx-${effect}` : null,
    className ?? null,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <span
      className={classes}
      role="img"
      aria-label={accessibleText}
      title={title}
      data-kind={kind}
      data-digits={digitCount}
      data-effect={effect ?? undefined}
    >
      <img className="te-stat-badge__icon" src={gameplayArt(`icons/${kind}-icon.webp`)} alt="" draggable={false} />
      <span className="te-stat-badge__value" aria-hidden="true">
        {value}
        {max != null ? <span className="te-stat-badge__max">/{max}</span> : null}
      </span>
    </span>
  );
}
