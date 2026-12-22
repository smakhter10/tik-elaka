import { useEffect, useRef, type ReactNode } from "react";
import { CARD_BACK_ARTWORK, FACTION_LABEL, type Faction } from "./types";
import "./cards.css";

export interface CardBackProps {
  faction: Faction;
  /**
   * When true the card turns to its front face. The front face only renders
   * when `front` content is supplied; otherwise the back stays visible.
   */
  faceUp?: boolean;
  /** Optional front-face content, for example a CharacterCard. */
  front?: ReactNode;
  /** Set false to swap faces without the 3D rotation. Defaults to true. */
  flipAnimation?: boolean;
  /** Optional artwork override (defaults to the faction card back). */
  artworkUrl?: string;
  className?: string;
  testId?: string;
}

/**
 * 2:3 card back using the original faction artwork. Carries no text, stats or
 * effects over the artwork and can flip in 3D to an optional front face.
 */
export function CardBack({
  faction,
  faceUp = false,
  front,
  flipAnimation = true,
  artworkUrl,
  className,
  testId,
}: CardBackProps) {
  const hasFront = front != null;
  const showFront = faceUp && hasFront;
  const backArt = artworkUrl ?? CARD_BACK_ARTWORK[faction];

  const backRef = useRef<HTMLSpanElement>(null);
  const frontRef = useRef<HTMLSpanElement>(null);

  // Remove the hidden face from the tab order / accessibility tree.
  useEffect(() => {
    const setInert = (el: HTMLElement | null, value: boolean) => {
      if (!el) return;
      (el as HTMLElement & { inert?: boolean }).inert = value;
    };
    setInert(backRef.current, showFront);
    setInert(frontRef.current, hasFront && !showFront);
  }, [showFront, hasFront]);

  const classes = ["te-card-back", className].filter(Boolean).join(" ");

  return (
    <div
      className={classes}
      data-faction={faction}
      data-faceup={showFront ? "true" : "false"}
      data-animated={flipAnimation ? "true" : "false"}
      data-testid={testId}
    >
      <span className="te-card-back__inner">
        <span
          ref={backRef}
          className="te-card-back__face te-card-back__face--back"
          aria-hidden={showFront ? true : undefined}
        >
          <img
            src={backArt}
            alt={showFront ? "" : `${FACTION_LABEL[faction]} card back`}
            className="te-card-back__art"
            draggable={false}
            decoding="async"
          />
        </span>
        {hasFront ? (
          <span
            ref={frontRef}
            className="te-card-back__face te-card-back__face--front"
            aria-hidden={!showFront ? true : undefined}
          >
            {front}
          </span>
        ) : null}
      </span>
    </div>
  );
}
