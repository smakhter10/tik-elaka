import { useText } from "../../i18n/useText";
import { gameplayArt } from "../../data/gameplayArt";
import { useState, type MouseEventHandler } from "react";
import { ImageOff } from "lucide-react";
import { LocationFlourish, LocationSeal } from "./ornaments";
import { useFitSingleLine, useFitToPanel } from "./useFitText";
import type { LocationCardData } from "./types";
import "./cards.css";

export type LocationCardVariant = "default" | "battlefield";

export interface LocationCardProps extends LocationCardData {
  /**
   * When false the card shows a decorative face-down state and does not
   * render its artwork, name or ability text. Defaults to true.
   */
  revealed?: boolean;
  /**
   * "default" keeps the full 3:2 showcase card (artwork + ability panel).
   * "battlefield" is the compact on-field variant: landscape artwork fills
   * the card with a Bangers name plate, a thinner cream-gold frame and no
   * permanent ability text (the ability opens in the inspection view).
   */
  variant?: LocationCardVariant;
  /** Optional accessible label when the card itself is the action button. */
  actionLabel?: string;
  onSelect?: MouseEventHandler<HTMLButtonElement>;
  className?: string;
  testId?: string;
  summary?: { description: string; timing?: string };
}

/**
 * Landscape 3:2 location card: artwork on top, dark teal ability panel below.
 * Neutral styling (no faction or stat indicators). Long names and ability
 * descriptions shrink to fit instead of overflowing.
 */
export function LocationCard({
  id,
  name,
  artworkUrl,
  abilityName: sourceAbilityName,
  abilityDescription: sourceAbilityDescription,
  revealed = true,
  variant = "default",
  actionLabel,
  onSelect,
  className,
  testId,
  summary,
}: LocationCardProps) {
  const t = useText();
  const displayName = t(name).toUpperCase();
  const abilityName = t(sourceAbilityName);
  const abilityDescription = t(sourceAbilityDescription);
  const isBattlefield = variant === "battlefield";
  // Include the reveal flag in the fit "text" so measurements re-run when the
  // face-down card swaps back to its face-up DOM.
  const titleRef = useFitSingleLine<HTMLSpanElement>(
    revealed ? displayName : "",
    isBattlefield
      ? { minFontSize: 9, minScale: 0.45, safetyScale: 0.06, step: 0.975 }
      : 22,
  );
  const { panelRef, textRef: descRef } = useFitToPanel<HTMLSpanElement, HTMLSpanElement>(
    revealed ? abilityDescription : "",
    9.5,
  );

  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const artFailed = failedUrl === artworkUrl;

  const classes = ["te-loc-card", revealed && summary && "te-loc-card--with-summary", className].filter(Boolean).join(" ");
  const ariaLabel = revealed
    ? `${displayName}, Location. ${abilityName}: ${abilityDescription}`
    : "Unrevealed location card";

  const flourishes = (
    <>
      <LocationFlourish className="te-loc-card__flourish te-loc-card__flourish--tl" />
      <LocationFlourish className="te-loc-card__flourish te-loc-card__flourish--tr" />
      <LocationFlourish className="te-loc-card__flourish te-loc-card__flourish--bl" />
      <LocationFlourish className="te-loc-card__flourish te-loc-card__flourish--br" />
    </>
  );

  const content = revealed ? (
    isBattlefield ? (
      <span key="location-revealed" className="te-loc-card__body te-loc-card__body--battlefield">
        <span className="te-loc-card__art-wrap">
          {artFailed ? (
            <span className="te-loc-card__art-fallback" aria-hidden="true">
              <ImageOff />
              <span>{t("Artwork unavailable")}</span>
            </span>
          ) : (
            <img
              key={artworkUrl}
              src={artworkUrl}
              alt=""
              className="te-loc-card__art"
              draggable={false}
              decoding="async"
              onError={() => setFailedUrl(artworkUrl)}
            />
          )}
          <span className="te-loc-card__art-shade" aria-hidden="true" />
        </span>

        <span className="te-loc-card__nameplate">
          <LocationFlourish className="te-loc-card__flourish te-loc-card__flourish--bl" />
          <LocationFlourish className="te-loc-card__flourish te-loc-card__flourish--br" />
          <span className="te-loc-card__title-fit">
            <span ref={titleRef} className="te-loc-card__title">
              {displayName}
            </span>
          </span>
        </span>

        {summary && <span className="te-loc-card__summary" data-testid="location-ability-summary">
          {summary.timing && <strong>{summary.timing}</strong>}
          <span>{t(summary.description)}</span>
        </span>}
        <span className="te-loc-card__frame" aria-hidden="true" />
      </span>
    ) : (
      <span key="location-revealed" className="te-loc-card__body">
        <span className="te-loc-card__art-wrap">
          {artFailed ? (
            <span className="te-loc-card__art-fallback" aria-hidden="true">
              <ImageOff />
              <span>{t("Artwork unavailable")}</span>
            </span>
          ) : (
            <img
              key={artworkUrl}
              src={artworkUrl}
              alt=""
              className="te-loc-card__art"
              draggable={false}
              decoding="async"
              onError={() => setFailedUrl(artworkUrl)}
            />
          )}
          <span className="te-loc-card__art-shade" aria-hidden="true" />
        </span>

        <span ref={panelRef} className="te-loc-card__panel">
          {flourishes}
          <span className="te-loc-card__content">
            <span className="te-loc-card__title-fit">
              <span ref={titleRef} className="te-loc-card__title">
                {displayName}
              </span>
            </span>
            <span className="te-loc-card__ability-row">
              <span className="te-loc-card__rule" aria-hidden="true" />
              <span className="te-loc-card__ability-name">{abilityName.toUpperCase()}</span>
              <span className="te-loc-card__rule" aria-hidden="true" />
            </span>
            <span ref={descRef} className="te-loc-card__desc">
              {abilityDescription}
            </span>
          </span>
        </span>

        <span className="te-loc-card__frame" aria-hidden="true" />
      </span>
    )
  ) : isBattlefield ? (
    <span
      key="location-unrevealed"
      className="te-loc-card__body te-loc-card__body--unrevealed te-loc-card__body--mist"
    >
      <img className="te-loc-card__art" src={gameplayArt("locations/location-unrevealed.webp")} alt="" draggable={false} />
      <span className="te-loc-card__mist" aria-hidden="true" />
      <span className="te-loc-card__back-flourishes" aria-hidden="true">
        {flourishes}
      </span>
      <span className="te-loc-card__seal" aria-hidden="true">
        <LocationSeal />
      </span>
      <span className="te-loc-card__mist-copy">
        <span className="te-loc-card__hidden-title">{t("Hidden")}</span>
        <span className="te-loc-card__unrevealed-caption">{t("Concealed location")}</span>
      </span>
      <span className="te-loc-card__frame" aria-hidden="true" />
    </span>
  ) : (
    <span key="location-unrevealed" className="te-loc-card__body te-loc-card__body--unrevealed">
      <span className="te-loc-card__back-pattern" aria-hidden="true" />
      <span className="te-loc-card__back-flourishes" aria-hidden="true">
        {flourishes}
      </span>
      <span className="te-loc-card__seal" aria-hidden="true">
        <LocationSeal />
      </span>
      <span className="te-loc-card__unrevealed-caption">{t("Unrevealed Location")}</span>
      <span className="te-loc-card__frame" aria-hidden="true" />
    </span>
  );

  if (onSelect) {
    return (
      <button
        type="button"
        className={classes}
        data-revealed={revealed ? "true" : "false"}
        data-variant={variant}
        data-testid={testId}
        data-card-id={revealed ? id : undefined}
        aria-label={actionLabel ?? ariaLabel}
        aria-description={revealed && summary ? [summary.timing, t(summary.description)].filter(Boolean).join(". ") : undefined}
        onClick={onSelect}
      >
        {content}
      </button>
    );
  }

  return (
    <div
      className={classes}
      data-revealed={revealed ? "true" : "false"}
      data-variant={variant}
      data-testid={testId}
      data-card-id={revealed ? id : undefined}
      role="img"
      aria-label={ariaLabel}
    >
      {content}
    </div>
  );
}
