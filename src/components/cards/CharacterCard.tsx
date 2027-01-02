import { useText } from "../../i18n/useText";
import { useEffect, useRef, useState, type MouseEventHandler } from "react";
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
  onSelect?: MouseEventHandler<HTMLButtonElement>;
  actionLabel?: string;
  /**
   * "default" keeps the approved showcase / hand sizing. "battlefield" is the
   * compact on-board variant: same design and structure, with smaller CSS
   * floors so Attack/HP stay legible on tiny mobile deployment tiles.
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
  lazyArtwork?: boolean;
  deferNameFit?: boolean;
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
  attack,
  hp,
  maxHp,
  abilityName,
  abilityDescription,
  selected = false,
  disabled = false,
  onSelect,
  actionLabel,
  variant = "default",
  fitOptions,
  className,
  testId,
  lazyArtwork,
  deferNameFit,
}: CharacterCardProps) {
  const t = useText();
  const displayName = t(name).toUpperCase();
  const isBattlefield = variant === "battlefield";
  // Start from the large CSS base size (clamp(24px, 19.5cqw, 58px)) and only
  // shrink for genuinely long names. Reserve a little width for the outline
  // and hard offset shadow so they never clip against the name plate.
  // The compact battlefield variant scales from a smaller CSS base and may
  // shrink further because deployed tiles can be much narrower than 120px.
  const nameRef = useFitSingleLine<HTMLSpanElement>(
    displayName,
    {
      ...(fitOptions ?? (isBattlefield
        ? { minFontSize: 6, minScale: 0.3, safetyScale: 0.08, step: 0.975 }
        : { minFontSize: 13, minScale: 0.5, safetyScale: 0.1, step: 0.975 })),
      defer: deferNameFit,
    },
  );

  // Fallback artwork state is tied to the URL so a new URL is always retried.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const artFailed = failedUrl === artworkUrl;

  // One-shot feedback animations when Attack / HP change after mount.
  const prevHp = useRef(hp);
  const prevAttack = useRef(attack);
  const fxSeq = useRef(0);
  const [hpFx, setHpFx] = useState<StatFeedback | null>(null);
  const [attackFx, setAttackFx] = useState<StatFeedback | null>(null);

  useEffect(() => {
    if (hp === prevHp.current) return;
    const kind = hp < prevHp.current ? "damage" : "heal";
    prevHp.current = hp;
    setHpFx({ kind, seq: ++fxSeq.current });
  }, [hp]);

  useEffect(() => {
    if (attack === prevAttack.current) return;
    const kind = attack > prevAttack.current ? "power-up" : "power-down";
    prevAttack.current = attack;
    setAttackFx({ kind, seq: ++fxSeq.current });
  }, [attack]);

  const ariaLabel = [
    actionLabel && t(actionLabel),
    `${displayName}, ${t(FACTION_LABEL[faction])} ${t("Echo")}, ${id}`,
    `${t("Energy")} ${energy}`,
    `${t("Attack")} ${attack}`,
    t("Health {hp} of {maxHp}", { hp, maxHp }),
    `${t("Ability")}: ${t(abilityName)}. ${t(abilityDescription)}`,
    selected ? t("Selected") : null,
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
            <span>{t("Artwork unavailable")}</span>
          </span>
        ) : (
          <img
            key={artworkUrl}
            src={artworkUrl}
            alt=""
            className="te-char-card__art"
            draggable={false}
            decoding="async"
            loading={lazyArtwork ? "lazy" : undefined}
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
            key={`attack-${attackFx ? attackFx.seq : "init"}`}
            kind="power"
            value={attack}
            effect={attackFx?.kind ?? null}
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
