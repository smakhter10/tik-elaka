import { Heart, Sword, Zap, type LucideIcon } from "lucide-react";
import "./cards.css";

export type StatBadgeKind = "energy" | "power" | "hp";

export type StatBadgeEffect = "damage" | "heal" | "power-up" | "power-down" | null;

const KIND_META: Record<StatBadgeKind, { icon: LucideIcon; label: string }> = {
  energy: { icon: Zap, label: "Energy" },
  power: { icon: Sword, label: "Power" },
  hp: { icon: Heart, label: "Health" },
};

export interface StatBadgeProps {
  kind: StatBadgeKind;
  value: number;
  /** Optional maximum (shown as "value/max", used for HP in expanded views). */
  max?: number;
  size?: "sm" | "md" | "lg";
  /** One-shot feedback animation (plays when the badge mounts / re-keys). */
  effect?: StatBadgeEffect;
  /** Accessible label prefix override ("Energy", "Power", "Health"). */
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
  const Icon = meta.icon;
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
      <Icon
        className="te-stat-badge__icon"
        aria-hidden="true"
        focusable="false"
        strokeWidth={2.2}
      />
      <span className="te-stat-badge__value" aria-hidden="true">
        {value}
        {max != null ? <span className="te-stat-badge__max">/{max}</span> : null}
      </span>
    </span>
  );
}
