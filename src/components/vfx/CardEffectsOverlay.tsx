/**
 * Reusable overlay layer that renders sprite effects over a CharacterCard (or
 * any sized box).
 *
 * The layer is `position: absolute; inset: 0` inside a `position: relative`
 * wrapper that contains the card, so effects are anchored to the card box,
 * can extend beyond its boundary, are never clipped by the card's internal
 * `overflow: hidden` artwork container, and sit above the artwork with
 * `pointer-events: none` so card interactions keep working.
 *
 * Effect width defaults to 140% of the card width (`sizeScale`), scaled via
 * CSS percentages so it tracks the card at any size without JS measurement.
 */
import type { CSSProperties } from "react";
import type { VfxEffectId, VfxFeedbackKind } from "../../data/vfx";
import { SpriteEffect } from "./SpriteEffect";
import "./vfx.css";

export interface VfxPlayback {
  /** Unique playback key — a fresh id per trigger restarts from frame zero. */
  id: string;
  effectId: VfxEffectId;
  /** Feedback family for the floating number; defaults to the registry kind. */
  kind?: VfxFeedbackKind;
  /** Magnitude shown on the floating number (absolute value). */
  amount?: number;
}

export interface CardEffectsOverlayProps {
  /** Active playbacks. Remove a playback on `onComplete` to unmount it. */
  playbacks: readonly VfxPlayback[];
  /** Effect width as a fraction of the card width. Default 1.4 (140%). */
  sizeScale?: number;
  /** Playback speed multiplier. Default 1. */
  speed?: number;
  /** Pixel offset from the card center (dev tuning). */
  offset?: { x: number; y: number };
  /** Called when a playback finishes; forward the id to remove it. */
  onComplete?: (playbackId: string) => void;
  className?: string;
}

export function CardEffectsOverlay({
  playbacks,
  sizeScale = 1.4,
  speed = 1,
  offset,
  onComplete,
  className,
}: CardEffectsOverlayProps) {
  return (
    <div
      className={["te-vfx-overlay", className].filter(Boolean).join(" ")}
      style={{ "--te-vfx-scale": String(sizeScale) } as CSSProperties}
      aria-hidden="true"
      data-testid="vfx-overlay"
    >
      {playbacks.map((playback) => (
        <SpriteEffect
          key={playback.id}
          effectId={playback.effectId}
          playbackId={playback.id}
          speed={speed}
          size="calc(var(--te-vfx-scale) * 100%)"
          offset={offset}
          onComplete={onComplete ? () => onComplete(playback.id) : undefined}
        />
      ))}
    </div>
  );
}