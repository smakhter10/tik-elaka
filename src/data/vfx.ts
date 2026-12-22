/**
 * Centralized VFX registry for the sprite-based gameplay animation system.
 *
 * Values are transcribed 1:1 from `artworks/vfx/manifest.json` (the supplied
 * generator manifest). The WebP sprite sheets themselves live in
 * `public/artworks/vfx/...` as byte-identical copies of the originals; the
 * manifest, frame PNGs and GIF previews are development references and are
 * never served or imported by gameplay code.
 *
 * Registering a new effect means adding one entry here (plus copying its
 * sprite sheet into `public/artworks/vfx/`); the renderer in
 * `src/components/vfx/` is generic and never needs to change.
 */
import { artworkUrl } from "./artwork";

export type VfxEffectId = "damage-impact" | "healing";

/** Gameplay feedback family an effect belongs to (drives tint/number colors). */
export type VfxFeedbackKind = "damage" | "heal";

export interface VfxEffectDef {
  /** Registry key, identical to the manifest `id`. */
  id: VfxEffectId;
  /** Human-readable label for dev tooling. */
  label: string;
  /** Feedback family (damage numbers red, healing numbers emerald, ...). */
  kind: VfxFeedbackKind;
  /** Sprite sheet URL (public/artworks/vfx/...). */
  sheetUrl: string;
  /** Atlas pixel dimensions (columns * frameWidth x rows * frameHeight). */
  frameWidth: number;
  frameHeight: number;
  gridColumns: number;
  gridRows: number;
  frameCount: number;
  /** Milliseconds per frame at 1x playback speed. */
  frameDurationMs: number;
  /** Total playback duration at 1x speed. */
  durationMs: number;
  /** Reference frame rate derived from the manifest (`fps`). */
  fps: number;
  /** One-shot effects always play once and remove themselves. */
  loop: boolean;
  /** Anchor as a fraction of the effect box (0.5 = visual center). */
  anchor: { x: number; y: number };
  /** Sprite sheets have transparent backgrounds. */
  alpha: boolean;
}

/** Manifest metadata for both supplied atlases (1024x1024, 4x4, 256px frames). */
const VFX_MANIFEST: readonly VfxEffectDef[] = [
  {
    id: "damage-impact",
    label: "Damage Impact",
    kind: "damage",
    sheetUrl: artworkUrl("vfx/damage-impact/damage-impact-sprite-sheet.webp"),
    frameWidth: 256,
    frameHeight: 256,
    gridColumns: 4,
    gridRows: 4,
    frameCount: 16,
    frameDurationMs: 25,
    durationMs: 400,
    fps: 40,
    loop: false,
    anchor: { x: 0.5, y: 0.5 },
    alpha: true,
  },
  {
    id: "healing",
    label: "Healing",
    kind: "heal",
    sheetUrl: artworkUrl("vfx/healing/healing-sprite-sheet.webp"),
    frameWidth: 256,
    frameHeight: 256,
    gridColumns: 4,
    gridRows: 4,
    frameCount: 16,
    frameDurationMs: 50,
    durationMs: 800,
    fps: 20,
    loop: false,
    anchor: { x: 0.5, y: 0.5 },
    alpha: true,
  },
];

export const VFX_EFFECTS: Record<VfxEffectId, VfxEffectDef> = Object.fromEntries(
  VFX_MANIFEST.map((def) => [def.id, def]),
) as Record<VfxEffectId, VfxEffectDef>;

export const VFX_EFFECT_IDS = VFX_MANIFEST.map((def) => def.id) as VfxEffectId[];

export function getVfxEffect(id: VfxEffectId): VfxEffectDef {
  const def = VFX_EFFECTS[id];
  if (!def) throw new Error(`Unknown VFX effect "${id}"`);
  return def;
}

/**
 * Default effect display size as a fraction of the target card width.
 * The brief specifies ~140%; callers can override per playback.
 */
export const VFX_DEFAULT_SCALE = 1.4;
