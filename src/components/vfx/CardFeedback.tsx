/**
 * Reusable CSS-based gameplay feedback for a card: damage shake, healing
 * glow and floating numbers.
 *
 * Wraps any card-sized child in a positioned, pointer-events-transparent
 * feedback layer. The HP/Attack badge pulses and the red hit vignette already
 * live inside `CharacterCard` (they trigger on stat changes); this component
 * adds the card-level reactions on top:
 *
 * - damage: brief horizontal shake (the built-in red flash covers the tint)
 * - heal: subtle emerald glow wash
 * - both: a floating number (Bangers display font) that rises, scales and
 *   fades; readable down to 80px cards via container-query sizing.
 *
 * Repeated triggers always restart the animation (alternating class names
 * keyed by a sequence counter), animations are cancelled cleanly on unmount,
 * and `prefers-reduced-motion` removes shake and float movement while keeping
 * the color feedback.
 */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type AnimationEvent,
  type ReactNode,
} from "react";
import "./vfx.css";

export type CardFeedbackKind = "damage" | "heal";

export interface CardFeedbackItem {
  /** Unique id per trigger — a fresh id restarts shake/glow and adds a float. */
  id: string;
  kind: CardFeedbackKind;
  /** Magnitude shown on the floating number (absolute value). */
  amount: number;
}

export interface CardFeedbackProps {
  /** Feedback triggers to display. Remove items via `onExpired`. */
  items: readonly CardFeedbackItem[];
  children: ReactNode;
  /** Enable the damage shake. Default true. */
  shakeEnabled?: boolean;
  /** Enable floating numbers. Default true. */
  floatsEnabled?: boolean;
  /** Enable the healing glow. Default true. */
  glowEnabled?: boolean;
  /** Called when a floating number's animation ends. */
  onExpired?: (id: string) => void;
  className?: string;
  testId?: string;
}

// Shake is nonessential motion: skip it entirely under reduced motion so no
// stale "shaking" state lingers (the CSS also neutralizes the animation).
const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function CardFeedback({
  items,
  children,
  shakeEnabled = true,
  floatsEnabled = true,
  glowEnabled = true,
  onExpired,
  className,
  testId,
}: CardFeedbackProps) {
  // Sequence counters pick an alternating animation name so consecutive
  // triggers of the same kind always restart (0 = inactive).
  const [damageSeq, setDamageSeq] = useState(0);
  const [healSeq, setHealSeq] = useState(0);
  const seenRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const fresh = items.filter((item) => !seenRef.current.has(item.id));
    if (fresh.length === 0) return;
    for (const item of fresh) seenRef.current.add(item.id);
    if (
      shakeEnabled &&
      !prefersReducedMotion() &&
      fresh.some((item) => item.kind === "damage")
    ) {
      setDamageSeq((seq) => seq + 1);
    }
    if (fresh.some((item) => item.kind === "heal" && glowEnabled)) {
      setHealSeq((seq) => seq + 1);
    }
  }, [items, shakeEnabled, glowEnabled]);

  const handleAnimationEnd = useCallback((event: AnimationEvent<HTMLElement>) => {
    const name = event.animationName;
    if (name === "te-vfx-shake-a" || name === "te-vfx-shake-b") {
      setDamageSeq(0);
    } else if (name === "te-vfx-glow-a" || name === "te-vfx-glow-b") {
      setHealSeq(0);
    }
  }, []);

  const shakeClass =
    damageSeq > 0
      ? damageSeq % 2 === 0
        ? "te-card-feedback--shake-a"
        : "te-card-feedback--shake-b"
      : null;
  const glowClass =
    healSeq > 0
      ? healSeq % 2 === 0
        ? "te-card-feedback--glow-a"
        : "te-card-feedback--glow-b"
      : null;

  const classes = ["te-card-feedback", shakeClass, glowClass, className]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      className={classes}
      onAnimationEnd={handleAnimationEnd}
      data-testid={testId}
      data-shaking={damageSeq > 0 ? "true" : "false"}
      data-glowing={healSeq > 0 ? "true" : "false"}
    >
      {children}
      {floatsEnabled ? (
        <div className="te-card-feedback__floats" aria-hidden="true">
          {items.map((item) => (
            <span
              key={item.id}
              className={`te-vfx-float te-vfx-float--${item.kind}`}
              data-testid="vfx-float"
              onAnimationEnd={() => onExpired?.(item.id)}
            >
              {item.kind === "damage" ? "−" : "+"}
              {item.amount}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}