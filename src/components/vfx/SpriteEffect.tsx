/**
 * Reusable sprite-sheet effect renderer.
 *
 * Plays a one-shot WebP sprite sheet (frames laid out row-major in a fixed
 * grid) over any positioned parent. The active frame is derived from elapsed
 * wall-clock time via requestAnimationFrame timestamps — never from an
 * assumed refresh rate — so playback is identical on 60Hz, 120Hz and throttled
 * tabs. The sheet is revealed with the percentage sprite technique
 * (`background-size: cols*100% rows*100%` + per-frame `background-position`),
 * which scales with the parent and never exposes adjacent frames.
 *
 * Performance: frames are applied straight to the DOM node through a ref, so
 * React never re-renders during playback. Preloading is gated by
 * `preloadImage` (decode included) before the first frame; every playback
 * starts at frame zero, plays once, and the rAF loop is cancelled on unmount
 * or re-key, so there are no timer/frame leaks.
 */
import { useEffect, useRef } from "react";
import { getVfxEffect, type VfxEffectId } from "../../data/vfx";
import {
  frameBackgroundPosition,
  frameIndexAt,
  preloadImage,
  sheetBackgroundSize,
} from "./spriteFrames";
import "./vfx.css";

export interface SpriteEffectProps {
  /** Registry key of the effect (see `src/data/vfx.ts`). */
  effectId: VfxEffectId;
  /**
   * Unique playback identifier. Changing it restarts playback from frame
   * zero; use a fresh id for every trigger so repeated plays always work.
   */
  playbackId: string | number;
  /** Playback speed multiplier. 1 = manifest speed, 2 = double speed. */
  speed?: number;
  /**
   * Display size. A number is pixels; a string is any CSS length (percentages
   * resolve against the positioned parent, which is how the overlay layer
   * scales effects with the target card). Defaults to 140px.
   */
  size?: number | string;
  /** Anchor inside the parent as fractions (default: registry center 0.5/0.5). */
  anchor?: { x: number; y: number };
  /** Pixel offset applied on top of the anchor (dev tuning). */
  offset?: { x: number; y: number };
  /** Called exactly once when playback finishes (last frame held). */
  onComplete?: () => void;
  className?: string;
}

export function SpriteEffect({
  effectId,
  playbackId,
  speed = 1,
  size = 140,
  anchor,
  offset,
  onComplete,
  className,
}: SpriteEffectProps) {
  const def = getVfxEffect(effectId);
  const nodeRef = useRef<HTMLSpanElement>(null);
  // Keep the latest callback without re-running the playback effect.
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    const node = nodeRef.current;
    if (!node) return;
    let cancelled = false;
    let rafId = 0;
    let startMs = 0;
    let completed = false;

    const applyFrame = (frame: number) => {
      node.style.backgroundPosition = frameBackgroundPosition(def, frame);
    };

    // Every playback starts from frame zero (React may keep the previous
    // DOM mutation when only playbackId changes, so reset explicitly).
    applyFrame(0);

    preloadImage(def.sheetUrl).then((loaded) => {
      if (cancelled || !loaded) return;
      const tick = (now: number) => {
        if (cancelled) return;
        if (startMs === 0) startMs = now;
        const frame = frameIndexAt(def, now - startMs, speed);
        if (frame === null) {
          if (!completed) {
            completed = true;
            applyFrame(def.frameCount - 1);
            onCompleteRef.current?.();
          }
          return;
        }
        applyFrame(frame);
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    });

    return () => {
      cancelled = true;
      if (rafId !== 0) cancelAnimationFrame(rafId);
    };
  }, [def, playbackId, speed]);

  const anchorX = anchor?.x ?? def.anchor.x;
  const anchorY = anchor?.y ?? def.anchor.y;
  const offsetX = offset?.x ?? 0;
  const offsetY = offset?.y ?? 0;

  return (
    <span
      ref={nodeRef}
      className={["te-sprite-effect", className].filter(Boolean).join(" ")}
      data-testid={`sprite-effect-${effectId}`}
      data-playback-id={String(playbackId)}
      data-effect-id={effectId}
      data-frame-width={def.frameWidth}
      data-frame-height={def.frameHeight}
      aria-hidden="true"
      style={{
        left: `${anchorX * 100}%`,
        top: `${anchorY * 100}%`,
        width: typeof size === "number" ? `${size}px` : size,
        aspectRatio: `${def.frameWidth} / ${def.frameHeight}`,
        backgroundImage: `url("${def.sheetUrl}")`,
        backgroundSize: sheetBackgroundSize(def),
        backgroundPosition: frameBackgroundPosition(def, 0),
        transform: `translate(calc(-50% + ${offsetX}px), calc(-50% + ${offsetY}px))`,
      }}
    />
  );
}