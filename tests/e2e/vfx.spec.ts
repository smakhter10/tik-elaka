import { test, expect, type Page } from "@playwright/test";

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });
  return errors;
}

const DAMAGE_SPRITE = '[data-testid="sprite-effect-damage-impact"]';
const HEAL_SPRITE = '[data-testid="sprite-effect-healing"]';
/** One sprite per card instance: main stage + 4 responsive widths. */
const INSTANCE_COUNT = 5;

interface VfxSnapshot {
  damageCount: number;
  healCount: number;
  damageWidths: number[];
  damagePositions: string[];
  floatTexts: string[];
  glowingCount: number;
  shakingCount: number;
}

/**
 * Single atomic in-page snapshot taken after the last action. Reading
 * sprites/floats/feedback state in one evaluate avoids locator round-trip
 * races while short-lived (400-900ms) effects are playing.
 *
 * `waitForFeedback` first polls (in-page) until a shake/glow feedback class
 * appears: those are applied from a passive effect, i.e. one React commit
 * after the parent state that spawns the floats/sprites.
 */
async function snapshot(
  page: Page,
  options?: { waitForFeedback?: boolean },
): Promise<VfxSnapshot> {
  const waitForFeedback = options?.waitForFeedback ?? false;
  return page.evaluate(
    (waitFor) =>
      new Promise<VfxSnapshot>((resolve) => {
        const collect = () => {
          const damage = Array.from(
            document.querySelectorAll('[data-testid="sprite-effect-damage-impact"]'),
          ) as HTMLElement[];
          const heal = document.querySelectorAll('[data-testid="sprite-effect-healing"]');
          const floats = Array.from(
            document.querySelectorAll('[data-testid="vfx-float"]'),
          );
          resolve({
            damageCount: damage.length,
            healCount: heal.length,
            damageWidths: damage.map((el) =>
              Number.parseFloat(getComputedStyle(el).width),
            ),
            damagePositions: damage.map((el) =>
              getComputedStyle(el).backgroundPosition,
            ),
            floatTexts: floats.map((el) => el.textContent),
            glowingCount: document.querySelectorAll('[data-glowing="true"]').length,
            shakingCount: document.querySelectorAll('[data-shaking="true"]').length,
          });
        };
        if (!waitFor) {
          requestAnimationFrame(collect);
          return;
        }
        const startedAt = performance.now();
        const poll = () => {
          if (
            document.querySelector('[data-glowing="true"], [data-shaking="true"]')
          ) {
            requestAnimationFrame(collect);
            return;
          }
          if (performance.now() - startedAt > 2000) {
            collect();
            return;
          }
          requestAnimationFrame(poll);
        };
        requestAnimationFrame(poll);
      }),
    waitForFeedback,
  );
}

/** Two background positions ~2 frames apart, sampled inside the page. */
async function framePositions(
  page: Page,
): Promise<{ first: string; second: string } | null> {
  return page.evaluate(
    () =>
      new Promise<{ first: string; second: string } | null>((resolve) => {
        const el = document.querySelector('[data-testid="sprite-effect-damage-impact"]');
        if (!el) {
          resolve(null);
          return;
        }
        // Wait for playback to actually start (the preload gate can delay the
        // first frame by a few tens of ms on a cold cache), then wait for an
        // actual frame change. Two refresh ticks can be shorter than 25 ms.
        const startedAt = performance.now();
        let first: string | undefined;
        const poll = () => {
          const pos = getComputedStyle(el).backgroundPosition;
          if (first && pos !== first && el.isConnected) {
            resolve({ first, second: pos });
            return;
          }
          if (!first && pos !== "0% 0%") first = pos;
          if (!el.isConnected || performance.now() - startedAt > 3000) {
            resolve(null);
            return;
          }
          requestAnimationFrame(poll);
        };
        requestAnimationFrame(poll);
      }),
  );
}

/** Main-stage card HP badge accessible name ("Health N"). */
async function hpText(page: Page, uid: string): Promise<string> {
  return page
    .getByTestId(`vfx-target-main-${uid}`)
    .getByRole("img", { name: /^Health \d+$/ })
    .getAttribute("aria-label")
    .then((value) => value ?? "");
}

/* ------------------------------------------------------------------ */
/* Tests                                                               */
/* ------------------------------------------------------------------ */

test.describe("VFX dev preview", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/vfx-preview.html");
  });

  test("renders the lab, four test cards, responsive sizes and background", async ({
    page,
  }) => {
    const errors = collectErrors(page);
    await expect(page.getByTestId("vfx-dev-page")).toBeVisible();
    await expect(page.locator(".vfx-dev__title")).toHaveText("VFX Lab");

    for (const uid of ["bonbibi", "chhayaraj", "tahsaan-guardian", "tahsaan-shadow"]) {
      await expect(page.getByTestId(`vfx-target-main-${uid}`)).toBeVisible();
    }
    for (const width of [80, 120, 160, 280]) {
      await expect(page.getByTestId(`vfx-target-w${width}`)).toBeVisible();
    }

    // Battlefield background artwork actually loads (and is styled, not in flow).
    const bg = await page.evaluate(() => {
      const layer = document.querySelector(".bf-bg");
      const imgs = Array.from(
        document.querySelectorAll<HTMLImageElement>(".bf-bg__img"),
      );
      return {
        absolute: layer ? getComputedStyle(layer).position === "absolute" : false,
        loaded: imgs.some((img) => img.complete && img.naturalWidth > 0),
      };
    });
    expect(bg.absolute).toBe(true);
    expect(bg.loaded).toBe(true);

    expect(errors).toEqual([]);
  });

  test("damage plays once, updates mock HP and cleans itself up", async ({
    page,
  }) => {
    const errors = collectErrors(page);
    // First trigger also fetches the sprite sheet; confirm it is served.
    const sheetResponse = page.waitForResponse(
      (response) =>
        response.url().includes("/artworks/vfx/") &&
        response.url().endsWith(".webp"),
      { timeout: 15_000 },
    );
    await page.getByTestId("vfx-dmg-3").click();
    expect((await sheetResponse).status()).toBe(200);

    const snap = await snapshot(page);
    expect(snap.damageCount).toBe(INSTANCE_COUNT);
    // Default size: 140% of the 200px main-stage card (responsive instances
    // scale proportionally, so the widest is the 280px card at 392px).
    expect(snap.damageWidths.some((w) => w > 270 && w < 290)).toBe(true);
    expect(snap.floatTexts).toHaveLength(INSTANCE_COUNT);
    expect(snap.floatTexts.every((text) => text === "−3")).toBe(true);

    await expect(page.locator(DAMAGE_SPRITE).first()).toHaveAttribute(
      "data-frame-width",
      "256",
    );

    // Mock HP drops 8 -> 5 (Bonbibi max 8).
    await expect
      .poll(() => hpText(page, "bonbibi"), { timeout: 3000 })
      .toContain("Health 5");

    // Play-once: ~400ms at 1x, then every effect unmounts (no leaks).
    await expect(page.locator(DAMAGE_SPRITE)).toHaveCount(0, { timeout: 4000 });
    await expect(page.locator('[data-testid="vfx-float"]')).toHaveCount(0, {
      timeout: 4000,
    });
    expect(errors).toEqual([]);
  });

  test("healing lasts ~800ms (longer than damage) and clamps at max HP", async ({
    page,
  }) => {
    // Damage first so healing has room to change the value.
    await page.getByTestId("vfx-dmg-5").click();
    await expect(page.locator(DAMAGE_SPRITE)).toHaveCount(0, { timeout: 4000 });
    await expect
      .poll(() => hpText(page, "bonbibi"), { timeout: 3000 })
      .toContain("Health 3");

    await page.getByTestId("vfx-heal-3").click();
    // 800ms at 1x: still playing half a second in.
    await page.waitForTimeout(500);
    await expect(page.locator(HEAL_SPRITE).first()).toBeVisible();
    // ...and finished shortly after.
    await expect(page.locator(HEAL_SPRITE)).toHaveCount(0, { timeout: 4000 });

    await page.getByTestId("vfx-heal-5").click();
    // 6 + 5 clamps at max HP (8).
    await expect
      .poll(() => hpText(page, "bonbibi"), { timeout: 3000 })
      .toContain("Health 8");
    // Already full: further healing stays clamped at max.
    await page.getByTestId("vfx-heal-5").click();
    await expect(page.locator(HEAL_SPRITE)).toHaveCount(0, { timeout: 4000 });
    await expect
      .poll(() => hpText(page, "bonbibi"), { timeout: 3000 })
      .toContain("Health 8");
  });

  test("damage clamps at 0 HP and Reset Health restores max", async ({ page }) => {
    await page.getByTestId("vfx-dmg-5").click();
    await expect(page.locator(DAMAGE_SPRITE)).toHaveCount(0, { timeout: 4000 });
    await page.getByTestId("vfx-dmg-5").click();
    await expect
      .poll(() => hpText(page, "bonbibi"), { timeout: 3000 })
      .toContain("Health 0");
    await expect(page.locator(DAMAGE_SPRITE)).toHaveCount(0, { timeout: 4000 });

    await page.getByTestId("vfx-reset").click();
    await expect
      .poll(() => hpText(page, "bonbibi"), { timeout: 3000 })
      .toContain("Health 8");
  });

  test("damage and healing play simultaneously without interference", async ({
    page,
  }) => {
    await page.getByTestId("vfx-simultaneous").click();
    const snap = await snapshot(page);
    // Both sprites on all five instances at the same time.
    expect(snap.damageCount).toBe(INSTANCE_COUNT);
    expect(snap.healCount).toBe(INSTANCE_COUNT);
    // Both floating numbers present (−5 damage, +3 heal) on every instance.
    expect(snap.floatTexts).toHaveLength(INSTANCE_COUNT * 2);
    expect(snap.floatTexts).toContain("−5");
    expect(snap.floatTexts).toContain("+3");

    // Net mock HP: 8 - 5 + 3 = 6.
    await expect
      .poll(() => hpText(page, "bonbibi"), { timeout: 3000 })
      .toContain("Health 6");

    // Both finish (healing is the longer one) and clean up.
    await expect(page.locator(DAMAGE_SPRITE)).toHaveCount(0, { timeout: 4000 });
    await expect(page.locator(HEAL_SPRITE)).toHaveCount(0, { timeout: 4000 });
    await expect(page.locator('[data-testid="vfx-float"]')).toHaveCount(0, {
      timeout: 4000,
    });
  });

  test("frames advance during playback (elapsed-time driven)", async ({ page }) => {
    await page.getByTestId("vfx-dmg-3").click();
    const positions = await framePositions(page);
    expect(positions).not.toBeNull();
    expect(positions!.second).not.toBe(positions!.first);
    await expect(page.locator(DAMAGE_SPRITE)).toHaveCount(0, { timeout: 4000 });
  });

  test("floating numbers stay opaque through the burst window and have a dark outline", async ({
    page,
  }) => {
    await page.getByTestId("vfx-dmg-3").click();
    const result = await page.evaluate(
      () =>
        new Promise<{ heldOpacity: number; outlineWidth: number; color: string } | null>(
          (resolve) => {
            const startedAt = performance.now();
            const poll = () => {
              const float = document.querySelector<HTMLElement>(
                '[data-testid="vfx-float"]',
              );
              const anim = float?.getAnimations()[0];
              if (float && anim) {
                // Seek to 400ms (~44% of 900ms): inside the hold plateau, while
                // the damage burst is still on screen. Readable contrast here is
                // required over bright artwork and the red/orange sprite.
                anim.pause();
                anim.currentTime = 400;
                const cs = getComputedStyle(float);
                resolve({
                  heldOpacity: Number.parseFloat(cs.opacity),
                  outlineWidth: Number.parseFloat(
                    cs.getPropertyValue("-webkit-text-stroke-width"),
                  ),
                  color: cs.color,
                });
                return;
              }
              if (performance.now() - startedAt > 3000) {
                resolve(null);
                return;
              }
              requestAnimationFrame(poll);
            };
            requestAnimationFrame(poll);
          },
        ),
    );
    expect(result).not.toBeNull();
    expect(result!.heldOpacity).toBeGreaterThan(0.95);
    expect(result!.outlineWidth).toBeGreaterThan(0);
    expect(result!.color).toBe("rgb(255, 125, 114)");
    await expect(page.locator(DAMAGE_SPRITE)).toHaveCount(0, { timeout: 4000 });
  });

  test("reduced motion keeps feedback readable: no shake, faded floats, timed glow", async ({
    page,
  }) => {
    // Default project setting is reducedMotion: "reduce".
    await page.getByTestId("vfx-dmg-3").click();
    const damage = await page.evaluate(
      () =>
        new Promise<{
          floatName: string;
          floatDuration: number;
          floatShaking: boolean;
          floatTransform: string;
        } | null>((resolve) => {
          const startedAt = performance.now();
          const poll = () => {
            const float = document.querySelector<HTMLElement>(
              '[data-testid="vfx-float"]',
            );
            const anim = float?.getAnimations()[0];
            if (float && anim) {
              anim.pause();
              anim.currentTime = 300; // inside the hold plateau
              const cs = getComputedStyle(float);
              resolve({
                floatName: cs.animationName,
                floatDuration: Number.parseFloat(cs.animationDuration),
                floatShaking: document.querySelector('[data-shaking="true"]') !== null,
                // Fade in place: only translateX centering, no rise/scale.
                floatTransform: cs.transform,
              });
              return;
            }
            if (performance.now() - startedAt > 3000) {
              resolve(null);
              return;
            }
            requestAnimationFrame(poll);
          };
          requestAnimationFrame(poll);
        }),
    );
    expect(damage).not.toBeNull();
    expect(damage!.floatName).toBe("te-vfx-float-reduced");
    // The global reduced-motion reset would make this 0.001ms; the VFX
    // override must keep the readable ~900ms lifetime.
    expect(damage!.floatDuration).toBeGreaterThan(0.8);
    expect(damage!.floatShaking).toBe(false);
    // Static transform: pure translateX centering (no Y translation, no scale).
    expect(damage!.floatTransform).toMatch(
      /^matrix\(1, 0, 0, 1, -\d+(\.\d+)?, 0\)$/,
    );
    await expect(page.locator(DAMAGE_SPRITE)).toHaveCount(0, { timeout: 4000 });
    await page.waitForTimeout(1000);

    await page.getByTestId("vfx-heal-3").click();
    const heal = await page.evaluate(
      () =>
        new Promise<{ glowDuration: number; floatDuration: number } | null>(
          (resolve) => {
            const startedAt = performance.now();
            const poll = () => {
              const fb = document.querySelector<HTMLElement>(
                ".te-card-feedback[data-glowing='true']",
              );
              const float = document.querySelector<HTMLElement>(
                '[data-testid="vfx-float"]',
              );
              const anim = float?.getAnimations()[0];
              if (fb && float && anim) {
                anim.pause();
                anim.currentTime = 300;
                resolve({
                  glowDuration: Number.parseFloat(
                    getComputedStyle(fb).animationDuration,
                  ),
                  floatDuration: Number.parseFloat(
                    getComputedStyle(float).animationDuration,
                  ),
                });
                return;
              }
              if (performance.now() - startedAt > 3000) {
                resolve(null);
                return;
              }
              requestAnimationFrame(poll);
            };
            requestAnimationFrame(poll);
          },
        ),
    );
    expect(heal).not.toBeNull();
    expect(heal!.glowDuration).toBeGreaterThan(0.7);
    expect(heal!.floatDuration).toBeGreaterThan(0.8);
    await expect(page.locator(HEAL_SPRITE)).toHaveCount(0, { timeout: 4000 });
  });

  test("effect size scales with the card width (default 140%, slider to 200%)", async ({
    page,
  }) => {
    await page.getByTestId("vfx-dmg-1").click();
    const snap = await snapshot(page);
    // Main-stage card is 200px wide -> 140% = 280px.
    expect(snap.damageWidths.some((w) => w > 270 && w < 290)).toBe(true);
    await expect(page.locator(DAMAGE_SPRITE)).toHaveCount(0, { timeout: 4000 });

    await page.getByTestId("vfx-size-slider").fill("200");
    await page.getByTestId("vfx-dmg-1").click();
    const bigSnap = await snapshot(page);
    expect(bigSnap.damageWidths.some((w) => w > 390 && w < 410)).toBe(true);
    await expect(page.locator(DAMAGE_SPRITE)).toHaveCount(0, { timeout: 4000 });
  });

  test("playback speed 0.5x stretches damage playback", async ({ page }) => {
    await page.getByTestId("vfx-speed-slider").fill("0.5");
    await page.getByTestId("vfx-dmg-3").click();
    // 400ms * 2 = 800ms at 0.5x: still playing at 550ms.
    await page.waitForTimeout(550);
    await expect(page.locator(DAMAGE_SPRITE).first()).toBeVisible();
    await expect(page.locator(DAMAGE_SPRITE)).toHaveCount(0, { timeout: 4000 });
  });

  test("effects work over Shadow cards and repeated playback is reliable", async ({
    page,
  }) => {
    const errors = collectErrors(page);
    // Select Shadow Tahsaan (max HP 5).
    await page.getByTestId("vfx-target-main-tahsaan-shadow").click();
    await expect(page.locator(".vfx-dev__target-line")).toContainText("Tahsaan");
    await expect(page.locator(".vfx-dev__target-line")).toContainText("Shadow");

    // Three rapid damage triggers: HP 5 -> 2, every playback cleans up.
    await page.getByTestId("vfx-dmg-1").click();
    await page.getByTestId("vfx-dmg-1").click();
    await page.getByTestId("vfx-dmg-1").click();
    await expect(page.locator(DAMAGE_SPRITE).first()).toBeVisible();
    await expect(page.locator(DAMAGE_SPRITE)).toHaveCount(0, { timeout: 5000 });
    await expect
      .poll(() => hpText(page, "tahsaan-shadow"), { timeout: 3000 })
      .toContain("Health 2");
    expect(errors).toEqual([]);
  });

  test("overlays never block card interactions", async ({ page }) => {
    // Trigger an effect, then immediately select another card through it.
    await page.getByTestId("vfx-dmg-3").click();
    await expect(page.locator(DAMAGE_SPRITE).first()).toBeVisible();
    await page.getByTestId("vfx-target-main-chhayaraj").click();
    await expect(page.locator(".vfx-dev__target-line")).toContainText("Chhayaraj");
    await expect(page.locator(DAMAGE_SPRITE)).toHaveCount(0, { timeout: 4000 });
  });

  test("toggles disable shake, floats and glow", async ({ page }) => {
    // Glow + floats on by default: heal shows both (atomic snapshot while
    // the ~760ms glow / ~900ms floats are still playing).
    await page.getByTestId("vfx-heal-3").click();
    const onSnap = await snapshot(page, { waitForFeedback: true });
    expect(onSnap.glowingCount).toBeGreaterThan(0);
    expect(onSnap.floatTexts).toHaveLength(INSTANCE_COUNT);
    expect(onSnap.floatTexts.every((text) => text === "+3")).toBe(true);
    await expect(page.locator(HEAL_SPRITE)).toHaveCount(0, { timeout: 4000 });

    // Turn everything off.
    await page.getByTestId("vfx-toggle-shake").uncheck();
    await page.getByTestId("vfx-toggle-floats").uncheck();
    await page.getByTestId("vfx-toggle-glow").uncheck();

    await page.getByTestId("vfx-dmg-3").click();
    await page.getByTestId("vfx-heal-3").click();
    await page.waitForTimeout(500);
    await expect(page.locator('[data-testid="vfx-float"]')).toHaveCount(0);
    await expect(page.locator('[data-glowing="true"]')).toHaveCount(0);
    await expect(page.locator(DAMAGE_SPRITE)).toHaveCount(0, { timeout: 4000 });
    await expect(page.locator(HEAL_SPRITE)).toHaveCount(0, { timeout: 4000 });
  });

  test("mobile viewport: effects play with no horizontal overflow", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/vfx-preview.html");
    await page.getByTestId("vfx-dmg-3").click();
    await expect(page.locator(DAMAGE_SPRITE).first()).toBeVisible();
    await expect(page.locator(DAMAGE_SPRITE)).toHaveCount(0, { timeout: 4000 });

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 2);
  });
});

test.describe("VFX dev preview (no-preference motion)", () => {
  test.use({ reducedMotion: "no-preference" });

  test("card shake runs on damage and stops when disabled", async ({ page }) => {
    await page.goto("/vfx-preview.html");
    await page.getByTestId("vfx-dmg-3").click();
    // Shake lasts ~420ms; the snapshot polls until the feedback class lands
    // (passive-effect commit) and then collects atomically inside the window.
    const snap = await snapshot(page, { waitForFeedback: true });
    expect(snap.shakingCount).toBeGreaterThan(0);
    await expect(page.locator(DAMAGE_SPRITE)).toHaveCount(0, { timeout: 4000 });

    await page.getByTestId("vfx-toggle-shake").uncheck();
    await page.getByTestId("vfx-dmg-3").click();
    await page.waitForTimeout(600);
    await expect(page.locator('[data-shaking="true"]')).toHaveCount(0);
  });
});

test.describe("VFX production isolation", () => {
  test("the production app exposes no VFX lab elements", async ({ page }) => {
    await page.goto("/?rules=v2&seed=7");
    await expect(page.locator('[data-testid="vfx-dev-page"]')).toHaveCount(0);
    await expect(page.locator('[data-testid^="sprite-effect-"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="vfx-overlay"]')).toHaveCount(0);
    await expect(page.locator('a[href*="vfx-preview"]')).toHaveCount(0);
  });
});
