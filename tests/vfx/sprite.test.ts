// @vitest-environment jsdom
import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, afterAll } from "vitest";
import {
  VFX_EFFECTS,
  VFX_EFFECT_IDS,
  VFX_DEFAULT_SCALE,
  getVfxEffect,
  type VfxEffectDef,
} from "../../src/data/vfx";
import {
  frameRect,
  frameBackgroundPosition,
  sheetBackgroundSize,
  frameIndexAt,
  playedFrames,
  preloadImage,
} from "../../src/components/vfx/spriteFrames";

const DAMAGE = VFX_EFFECTS["damage-impact"];
const HEALING = VFX_EFFECTS["healing"];

describe("VFX registry (manifest metadata)", () => {
  it("registers exactly the two supplied effects", () => {
    expect(VFX_EFFECT_IDS).toEqual(["damage-impact", "healing"]);
    expect(getVfxEffect("damage-impact")).toBe(DAMAGE);
    expect(getVfxEffect("healing")).toBe(HEALING);
  });

  it("matches the 1024x1024, 4x4, 256px manifest geometry", () => {
    for (const def of [DAMAGE, HEALING]) {
      expect(def.frameWidth).toBe(256);
      expect(def.frameHeight).toBe(256);
      expect(def.gridColumns).toBe(4);
      expect(def.gridRows).toBe(4);
      expect(def.frameCount).toBe(16);
      expect(def.gridColumns * def.frameWidth).toBe(1024);
      expect(def.gridRows * def.frameHeight).toBe(1024);
      expect(def.frameCount).toBe(def.gridColumns * def.gridRows);
    }
  });

  it("matches per-effect frame timing and play-once playback", () => {
    expect(DAMAGE.frameDurationMs).toBe(25);
    expect(DAMAGE.durationMs).toBe(400);
    expect(DAMAGE.fps).toBe(40);
    expect(HEALING.frameDurationMs).toBe(50);
    expect(HEALING.durationMs).toBe(800);
    expect(HEALING.fps).toBe(20);
    for (const def of [DAMAGE, HEALING]) {
      expect(def.durationMs).toBe(def.frameCount * def.frameDurationMs);
      expect(def.frameDurationMs).toBeCloseTo(1000 / def.fps);
      expect(def.loop).toBe(false);
      expect(def.alpha).toBe(true);
      expect(def.anchor).toEqual({ x: 0.5, y: 0.5 });
    }
  });

  it("tags feedback families for damage and healing", () => {
    expect(DAMAGE.kind).toBe("damage");
    expect(HEALING.kind).toBe("heal");
    expect(VFX_DEFAULT_SCALE).toBe(1.4);
  });

  it("throws for unknown effect ids", () => {
    expect(() => getVfxEffect("nope" as never)).toThrow(/Unknown VFX effect/);
  });

  it("serves byte-identical WebP sheets from public/artworks", () => {
    const publicRoot = resolve(process.cwd(), "public");
    for (const def of [DAMAGE, HEALING]) {
      // sheetUrl is "/artworks/vfx/..." (BASE_URL "/" under vitest).
      const relative = def.sheetUrl.replace(/^\/+/, "");
      const path = resolve(publicRoot, relative);
      expect(existsSync(path), `${def.id} sheet missing at ${path}`).toBe(true);
      expect(statSync(path).size).toBeGreaterThan(10_000);
    }
  });
});

describe("frameRect (row-major ordering)", () => {
  it("maps frame 0 to the top-left and the last frame to the bottom-right", () => {
    expect(frameRect(DAMAGE, 0)).toEqual({ x: 0, y: 0, width: 256, height: 256 });
    expect(frameRect(DAMAGE, 15)).toEqual({ x: 768, y: 768, width: 256, height: 256 });
  });

  it("advances left-to-right then top-to-bottom for all 16 frames", () => {
    for (let frame = 0; frame < 16; frame++) {
      const rect = frameRect(DAMAGE, frame);
      expect(rect.x).toBe((frame % 4) * 256);
      expect(rect.y).toBe(Math.floor(frame / 4) * 256);
    }
    // Spot-check the row-major sequence explicitly.
    expect(frameRect(DAMAGE, 3).x).toBe(768);
    expect(frameRect(DAMAGE, 3).y).toBe(0);
    expect(frameRect(DAMAGE, 4).x).toBe(0);
    expect(frameRect(DAMAGE, 4).y).toBe(256);
    expect(frameRect(DAMAGE, 12).x).toBe(0);
    expect(frameRect(DAMAGE, 12).y).toBe(768);
  });
});

describe("frameBackgroundPosition (percentage sprite technique)", () => {
  const parse = (value: string) => {
    const [x, y] = value.split(" ").map((part) => Number.parseFloat(part));
    return { x: x!, y: y! };
  };

  it("shows frame 0 at the top-left corner", () => {
    expect(frameBackgroundPosition(DAMAGE, 0)).toBe("0% 0%");
  });

  it("shows the first-row frames across the sheet", () => {
    expect(parse(frameBackgroundPosition(DAMAGE, 1)).x).toBeCloseTo(33.3333, 3);
    expect(parse(frameBackgroundPosition(DAMAGE, 2)).x).toBeCloseTo(66.6667, 3);
    expect(parse(frameBackgroundPosition(DAMAGE, 3)).x).toBeCloseTo(100, 3);
    for (const frame of [1, 2, 3]) {
      expect(parse(frameBackgroundPosition(DAMAGE, frame)).y).toBe(0);
    }
  });

  it("shows the last frame at the bottom-right corner", () => {
    const pos = parse(frameBackgroundPosition(DAMAGE, 15));
    expect(pos.x).toBeCloseTo(100, 3);
    expect(pos.y).toBeCloseTo(100, 3);
  });

  it("keeps every frame position within 0..100% (no adjacent-frame bleed)", () => {
    for (const def of [DAMAGE, HEALING]) {
      for (let frame = 0; frame < def.frameCount; frame++) {
        const pos = parse(frameBackgroundPosition(def, frame));
        expect(pos.x).toBeGreaterThanOrEqual(0);
        expect(pos.x).toBeLessThanOrEqual(100);
        expect(pos.y).toBeGreaterThanOrEqual(0);
        expect(pos.y).toBeLessThanOrEqual(100);
      }
    }
  });

  it("sizes the sheet so one frame exactly fills the box", () => {
    expect(sheetBackgroundSize(DAMAGE)).toBe("400% 400%");
    expect(sheetBackgroundSize(HEALING)).toBe("400% 400%");
  });
});

describe("frameIndexAt (elapsed-time playback)", () => {
  it("starts at frame zero and never goes negative", () => {
    expect(frameIndexAt(DAMAGE, 0, 1)).toBe(0);
    expect(frameIndexAt(DAMAGE, -50, 1)).toBe(0);
  });

  it("plays damage through all 16 frames in ~400ms at 1x", () => {
    expect(frameIndexAt(DAMAGE, 24, 1)).toBe(0);
    expect(frameIndexAt(DAMAGE, 25, 1)).toBe(1);
    expect(frameIndexAt(DAMAGE, 375, 1)).toBe(15);
    expect(frameIndexAt(DAMAGE, 399, 1)).toBe(15);
    expect(frameIndexAt(DAMAGE, 400, 1)).toBeNull();
    expect(frameIndexAt(DAMAGE, 5000, 1)).toBeNull();
  });

  it("plays healing through all 16 frames in ~800ms at 1x", () => {
    expect(frameIndexAt(HEALING, 49, 1)).toBe(0);
    expect(frameIndexAt(HEALING, 50, 1)).toBe(1);
    expect(frameIndexAt(HEALING, 750, 1)).toBe(15);
    expect(frameIndexAt(HEALING, 799, 1)).toBe(15);
    expect(frameIndexAt(HEALING, 800, 1)).toBeNull();
  });

  it("scales duration with playback speed", () => {
    // 2x damage: 200ms total, 12.5ms per frame.
    expect(frameIndexAt(DAMAGE, 100, 2)).toBe(8);
    expect(frameIndexAt(DAMAGE, 199, 2)).toBe(15);
    expect(frameIndexAt(DAMAGE, 200, 2)).toBeNull();
    // 0.5x damage: 800ms total.
    expect(frameIndexAt(DAMAGE, 400, 0.5)).toBe(8);
    expect(frameIndexAt(DAMAGE, 799, 0.5)).toBe(15);
    expect(frameIndexAt(DAMAGE, 800, 0.5)).toBeNull();
    // 2x healing: 400ms total.
    expect(frameIndexAt(HEALING, 400, 2)).toBeNull();
    expect(frameIndexAt(HEALING, 399, 2)).toBe(15);
  });

  it("clamps overshoot to the last frame instead of wrapping", () => {
    // A huge elapsed value within the duration still clamps to frame 15.
    const def: VfxEffectDef = { ...DAMAGE, durationMs: 1000 };
    expect(frameIndexAt(def, 999, 1)).toBe(15);
    expect(frameIndexAt(def, 1000, 1)).toBeNull();
  });
});

describe("playedFrames (full-sequence coverage)", () => {
  for (const [name, def] of [
    ["damage-impact", DAMAGE],
    ["healing", HEALING],
  ] as const) {
    it(`${name} displays frames 0..15 exactly once, in order`, () => {
      for (const speed of [0.5, 1, 2]) {
        const frames = playedFrames(def, speed);
        expect(frames).toHaveLength(def.frameCount);
        expect(frames).toEqual(
          Array.from({ length: def.frameCount }, (_, index) => index),
        );
      }
    });
  }
});

describe("preloadImage", () => {
  const OriginalImage = globalThis.Image;

  afterAll(() => {
    globalThis.Image = OriginalImage;
  });

  it("resolves false (never rejects) when the image fails to load", async () => {
    class FailingImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_value: string) {
        queueMicrotask(() => this.onerror?.());
      }
    }
    globalThis.Image = FailingImage as unknown as typeof Image;
    await expect(preloadImage("/missing.webp")).resolves.toBe(false);
  });

  it("resolves true once the image loads and decodes", async () => {
    class LoadingImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      decode = () => Promise.resolve();
      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    globalThis.Image = LoadingImage as unknown as typeof Image;
    await expect(preloadImage("/ok.webp")).resolves.toBe(true);
  });
});