/**
 * Pure sprite-sheet frame math for the VFX renderer.
 *
 * Everything here is framework-free so it can be unit tested directly and so
 * the renderer component stays a thin shell. Frame selection uses elapsed
 * time (via rAF timestamps), never a fixed per-tick increment, so playback is
 * refresh-rate independent.
 *
 * Positioning uses the classic percentage sprite technique: the sheet is
 * rendered at `gridColumns * 100%` x `gridRows * 100%` of the effect box and
 * each frame is revealed with `background-position: (col/(cols-1))% (row/(rows-1))%`.
 * That keeps playback resolution-independent (the effect scales with the card
 * via CSS) while showing exactly one frame at a time.
 */
import type { VfxEffectDef } from "../../data/vfx";

export interface SpriteFrameRect {
  /** Top-left of the frame inside the sheet, in atlas pixels. */
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Row-major frame rectangle: frame 0 top-left, last frame bottom-right. */
export function frameRect(def: VfxEffectDef, frame: number): SpriteFrameRect {
  const column = frame % def.gridColumns;
  const row = Math.floor(frame / def.gridColumns);
  return {
    x: column * def.frameWidth,
    y: row * def.frameHeight,
    width: def.frameWidth,
    height: def.frameHeight,
  };
}

/**
 * `background-position` that reveals exactly `frame` (row-major) when the
 * sheet is rendered at `gridColumns*100%` x `gridRows*100%` of the box.
 * Percentages are exact for any box size, so adjacent frames are never
 * exposed and no pixel measurement of the card is required.
 */
export function frameBackgroundPosition(def: VfxEffectDef, frame: number): string {
  const column = frame % def.gridColumns;
  const row = Math.floor(frame / def.gridColumns);
  const px = def.gridColumns > 1 ? (column / (def.gridColumns - 1)) * 100 : 0;
  const py = def.gridRows > 1 ? (row / (def.gridRows - 1)) * 100 : 0;
  return `${px}% ${py}%`;
}

/** `background-size` that makes one frame exactly fill the effect box. */
export function sheetBackgroundSize(def: VfxEffectDef): string {
  return `${def.gridColumns * 100}% ${def.gridRows * 100}%`;
}

/**
 * Frame index for `elapsedMs` at `speed` playback speed.
 *
 * Returns `null` once the effect finished (play-once, no loop). The clamp at
 * the last frame guarantees the final frame is fully visible before completion
 * and that elapsed-time overshoot never wraps to frame 0.
 */
export function frameIndexAt(
  def: VfxEffectDef,
  elapsedMs: number,
  speed: number,
): number | null {
  const duration = def.durationMs / Math.max(speed, 0.0001);
  if (elapsedMs >= duration) return null;
  const frameDuration = duration / def.frameCount;
  const raw = Math.floor(elapsedMs / frameDuration);
  return Math.min(Math.max(raw, 0), def.frameCount - 1);
}

/**
 * Frames actually displayed for the full playback, in order. Used by tests to
 * prove all 16 frames play in sequence and each frame gets the expected share
 * of the duration.
 */
export function playedFrames(
  def: VfxEffectDef,
  speed: number,
  samplesPerFrame = 4,
): number[] {
  const duration = def.durationMs / Math.max(speed, 0.0001);
  const seen: number[] = [];
  for (let i = 0; i < def.frameCount * samplesPerFrame; i++) {
    const elapsed = ((i + 0.5) / (def.frameCount * samplesPerFrame)) * duration;
    const frame = frameIndexAt(def, elapsed, speed);
    if (frame !== null && seen[seen.length - 1] !== frame) seen.push(frame);
  }
  return seen;
}

/**
 * Preload an image and resolve once it is both decoded and fully loaded.
 * Resolves `false` (instead of rejecting) when the image fails, so callers can
 * fall back gracefully instead of crashing the UI.
 */
export function preloadImage(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => {
      if (typeof image.decode === "function") {
        image
          .decode()
          .catch(() => undefined)
          .then(() => resolve(true));
      } else {
        resolve(true);
      }
    };
    image.onerror = () => resolve(false);
    image.src = url;
  });
}