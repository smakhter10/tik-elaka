import { useEffect, useRef, useState, type AnimationEvent, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { ImageOff, Moon, Shield, Sparkles, X } from "lucide-react";
import { StatBadge } from "./StatBadge";
import { CornerFlourish } from "./ornaments";
import { FACTION_LABEL, type CharacterCardData } from "./types";
import "./cards.css";

export interface CardDetailModalProps {
  /** Card to display. Pass null to close the modal. */
  card: CharacterCardData | null;
  onClose: () => void;
  testId?: string;
}

type Phase = "open" | "closing" | "closed";

/**
 * Expanded comic-style detail view for a character card: larger art, name,
 * Energy / Power / HP, faction and the full ability description.
 * Accessible dialog: focus moves to the close button, Tab is trapped,
 * Escape / backdrop click closes, background scroll is locked.
 */
export function CardDetailModal({ card, onClose, testId }: CardDetailModalProps) {
  const [displayed, setDisplayed] = useState<CharacterCardData | null>(card);
  const [phase, setPhase] = useState<Phase>(card ? "open" : "closed");
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  // Keep the last card mounted while the exit animation plays, and reopen
  // instantly if a new card arrives mid-close.
  if (card && (displayed == null || card !== displayed || phase === "closing")) {
    setDisplayed(card);
    setPhase("open");
  } else if (!card && displayed && phase === "open") {
    setPhase("closing");
  }

  const isOpen = displayed != null;
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  // Fallback unmount in case animationend never fires (e.g. animations off).
  // Under reduced-motion the exit animation is disabled, so unmount at once.
  useEffect(() => {
    if (phase !== "closing") return;
    const prefersReducedMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReducedMotion) {
      setDisplayed(null);
      setPhase("closed");
      return;
    }
    const timer = window.setTimeout(() => {
      setDisplayed(null);
      setPhase("closed");
    }, 340);
    return () => window.clearTimeout(timer);
  }, [phase]);

  // Focus management, focus trap, Escape handling and scroll lock.
  useEffect(() => {
    if (!isOpen) return;
    const dialog = dialogRef.current;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus({ preventScroll: true });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab" || !dialog) return;

      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.getClientRects().length > 0);

      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;

      if (event.shiftKey) {
        if (active === first || !dialog.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !dialog.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previouslyFocused && typeof previouslyFocused.focus === "function") {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, [isOpen]);

  if (!displayed) return null;

  const displayName = displayed.name.toUpperCase();
  const FactionIcon = displayed.faction === "GUARDIAN" ? Shield : Moon;
  const artFailed = failedUrl === displayed.artworkUrl;
  const hpPercent = Math.max(0, Math.min(100, (displayed.hp / Math.max(1, displayed.maxHp)) * 100));

  const handleBackdropMouseDown = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) onCloseRef.current();
  };

  const handleDialogAnimationEnd = (event: AnimationEvent<HTMLDivElement>) => {
    if (phase === "closing" && event.target === event.currentTarget) {
      setDisplayed(null);
      setPhase("closed");
    }
  };

  return createPortal(
    <div
      className="te-detail"
      data-phase={phase}
      data-faction={displayed.faction}
      data-testid={testId ?? "card-detail-modal"}
      onMouseDown={handleBackdropMouseDown}
    >
      <div
        ref={dialogRef}
        className="te-detail__dialog"
        data-phase={phase}
        role="dialog"
        aria-modal="true"
        aria-labelledby="te-detail-name"
        aria-describedby="te-detail-ability-desc"
        tabIndex={-1}
        onAnimationEnd={handleDialogAnimationEnd}
      >
        <button
          ref={closeButtonRef}
          type="button"
          className="te-detail__close"
          onClick={() => onCloseRef.current()}
          aria-label="Close card details"
        >
          <X aria-hidden="true" />
        </button>

        <div className="te-detail__art-col">
          <div className="te-detail__art-frame">
            {artFailed ? (
              <div className="te-detail__art-fallback" aria-hidden="true">
                <ImageOff />
                <span>Artwork unavailable</span>
              </div>
            ) : (
              <img
                key={displayed.artworkUrl}
                src={displayed.artworkUrl}
                alt={`${displayed.name} artwork`}
                className="te-detail__art"
                draggable={false}
                decoding="async"
                onError={() => setFailedUrl(displayed.artworkUrl)}
              />
            )}
            <span className="te-detail__art-line" aria-hidden="true" />
            <CornerFlourish className="te-detail__flourish te-detail__flourish--tl" />
            <CornerFlourish className="te-detail__flourish te-detail__flourish--br" />
          </div>
        </div>

        <div className="te-detail__info">
          <div className="te-detail__meta">
            <span className="te-detail__faction">
              <FactionIcon aria-hidden="true" />
              {FACTION_LABEL[displayed.faction]}
            </span>
            <span className="te-detail__id">{displayed.id}</span>
          </div>

          <h2 id="te-detail-name" className="te-detail__name">
            {displayName}
          </h2>

          <div className="te-detail__stats">
            <div className="te-detail__stat">
              <StatBadge kind="energy" value={displayed.energy} size="lg" />
              <span className="te-detail__stat-label">Energy</span>
            </div>
            <div className="te-detail__stat">
              <StatBadge kind="power" value={displayed.power} size="lg" />
              <span className="te-detail__stat-label">Power</span>
            </div>
            <div className="te-detail__stat">
              <StatBadge kind="hp" value={displayed.hp} max={displayed.maxHp} size="lg" />
              <span className="te-detail__stat-label">Health</span>
              <span className="te-detail__hpbar" aria-hidden="true">
                <span className="te-detail__hpbar-fill" style={{ width: `${hpPercent}%` }} />
              </span>
            </div>
          </div>

          <div className="te-detail__ability">
            <div className="te-detail__ability-head">
              <Sparkles aria-hidden="true" />
              <span>Ability</span>
            </div>
            <h3 className="te-detail__ability-name">{displayed.abilityName}</h3>
            <p id="te-detail-ability-desc" className="te-detail__ability-desc">
              {displayed.abilityDescription}
            </p>
          </div>

          <p className="te-detail__hint">
            Press <kbd>Esc</kbd> to close
          </p>
        </div>
      </div>
    </div>,
    document.body,
  );
}
