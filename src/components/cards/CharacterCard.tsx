import { useEffect, useRef, useState } from "react";
import { ImageOff } from "lucide-react";
import { StatBadge } from "./StatBadge";
import { CornerFlourish } from "./ornaments";
import { useFitSingleLine, type FitSingleLineOptions } from "./useFitText";
import { FACTION_LABEL, type CharacterCardData } from "./types";
import "./cards.css";

export type CharacterCardVariant = "default" | "battlefield";

export interface CharacterCardProps extends CharacterCardData {
  selected?: boolean;
  disabled?: boolean;
  /** Called on click, tap, Enter or Space. Parent decides what activation does. */
  onSelect?: () => void;
  /**
   * "default" keeps the approved showcase / hand sizing. "battlefield" is the
   * compact on-board variant: same design and structure, with smaller CSS
   * floors so Power/HP stay legible on tiny mobile deployment tiles.
   */
  variant?: CharacterCardVariant;
  /**
   * Optional override for the single-line name fitting. When omitted the
   * approved defaults for the chosen variant are used, so the showcase cards
   * are unaffected. The battlefield hand passes a smaller floor because hand
   * cards can be narrower than the 120px showcase minimum on phones.
   */
  fitOptions?: FitSingleLineOptions;
  className?: string;
  testId?: string;
}

interface StatFeedback {
  kind: "damage" | "heal" | "power-up" | "power-down";
  seq: number;
}

/**
 * Full-art character (Echo) card. Renders at any width with a locked 2:3
 * aspect ratio; all internals scale with container query units.
 * The compact card intentionally omits ability text - click/tap should open
 * the expanded CardDetailModal supplied by the parent.
 */
export function CharacterCard({
  id,
  name,
  faction,
  artworkUrl,
  energy,
  power,
  hp,
  maxHp,
  abilityName,
  abilityDescription,
  selected = false,
  disabled = false,
  onSelect,
  variant = "default",
  fitOptions,
  className,
  testId,
}: CharacterCardProps) {
  const displayName = name.toUpperCase();
  const isBattlefield = variant === "battlefield";
  // Start from the large CSS base size (clamp(24px, 19.5cqw, 58px)) and only
  // shrink for genuinely long names. Reserve a little width for the outline
  // and hard offset shadow so they never clip against the name plate.
  // The compact battlefield variant scales from a smaller CSS base and may
  // shrink further because deployed tiles can be much narrower than 120px.
  const nameRef = useFitSingleLine<HTMLSpanElement>(
    displayName,
    fitOptions ??
      (isBattlefield
        ? { minFontSize: 6, minScale: 0.3, safetyScale: 0.08, step: 0.975 }
        : { minFontSize: 13, minScale: 0.5, safetyScale: 0.1, step: 0.975 }),
  );

  // Fallback artwork state is tied to the URL so a new URL is always retried.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const artFailed = failedUrl === artworkUrl;

  // One-shot feedback animations when Power / HP change after mount.
  const prevHp = useRef(hp);
  const prevPower = useRef(power);
  const fxSeq = useRef(0);
  const [hpFx, setHpFx] = useState<StatFeedback | null>(null);
  const [powerFx, setPowerFx] = useState<StatFeedback | null>(null);

  useEffect(() => {
    if (hp === prevHp.current) return;
    const kind = hp < prevHp.current ? "damage" : "heal";
    prevHp.current = hp;
    setHpFx({ kind, seq: ++fxSeq.current });
  }, [hp]);

  useEffect(() => {
    if (power === prevPower.current) return;
    const kind = power > prevPower.current ? "power-up" : "power-down";
    prevPower.current = power;
    setPowerFx({ kind, seq: ++fxSeq.current });
  }, [power]);

  const ariaLabel = [
    `${displayName}, ${FACTION_LABEL[faction]} Echo, ${id}`,
    `Energy ${energy}`,
    `Power ${power}`,
    `Health ${hp} of ${maxHp}`,
    `Ability: ${abilityName}. ${abilityDescription}`,
    selected ? "Selected" : null,
  ]
    .filter(Boolean)
    .join(". ");

  const classes = ["te-char-card", className].filter(Boolean).join(" ");

  return (
    <button
      type="button"
      className={classes}
      data-faction={faction}
      data-variant={variant}
      data-selected={selected ? "true" : "false"}
      data-disabled={disabled ? "true" : "false"}
      aria-label={ariaLabel}
      aria-pressed={selected}
      disabled={disabled}
      onClick={onSelect}
      data-testid={testId}
      data-card-id={id}
      data-definition-id={id}
    >
      <span className="te-char-card__body">
        {artFailed ? (
          <span className="te-char-card__art-fallback" aria-hidden="true">
            <ImageOff />
            <span>Artwork unavailable</span>
          </span>
        ) : (
          <img
            key={artworkUrl}
            src={artworkUrl}
            alt=""
            className="te-char-card__art"
            draggable={false}
            decoding="async"
            onError={() => setFailedUrl(artworkUrl)}
          />
        )}

        <span className="te-char-card__shade" aria-hidden="true" />
        <span
          className="te-char-card__faction-edge te-char-card__faction-edge--left"
          aria-hidden="true"
        />
        <span
          className="te-char-card__faction-edge te-char-card__faction-edge--right"
          aria-hidden="true"
        />
        <span className="te-char-card__frame" aria-hidden="true" />

        <span
          className="te-char-card__corner te-char-card__corner--left"
          aria-hidden="true"
        >
          <CornerFlourish />
        </span>
        <span
          className="te-char-card__corner te-char-card__corner--right"
          aria-hidden="true"
        >
          <CornerFlourish />
        </span>

        <span className="te-char-card__vitals">
          <StatBadge
            key={`power-${powerFx ? powerFx.seq : "init"}`}
            kind="power"
            value={power}
            effect={powerFx?.kind ?? null}
          />
          <StatBadge
            key={`hp-${hpFx ? hpFx.seq : "init"}`}
            kind="hp"
            value={hp}
            effect={hpFx?.kind ?? null}
          />
        </span>

        {hpFx?.kind === "damage" ? (
          <span key={`hit-${hpFx.seq}`} className="te-char-card__hit" aria-hidden="true" />
        ) : null}

        <span className="te-char-card__name-wrap">
          <span className="te-char-card__name-fit">
            <span ref={nameRef} className="te-char-card__name">
              {displayName}
            </span>
          </span>
        </span>
      </span>

      {/* Outside the clipped body so the medallion can overlap the frame. */}
      <StatBadge kind="energy" value={energy} className="te-char-card__energy" />

      <span className="te-char-card__ring" aria-hidden="true" />
    </button>
  );
}
