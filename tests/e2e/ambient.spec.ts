import { expect, test, type Page } from "@playwright/test";
import { inspectForDeployment } from "./inspectHand";

interface FrameTrace {
  frames: number;
  detachedFrames: number;
  dots: { x: number; y: number; alpha: number }[];
  visibility: (hidden: boolean) => void;
}

declare global {
  interface Window { __ambientTrace: FrameTrace }
}

async function traceCanvas(page: Page) {
  await page.addInitScript(() => {
    let hidden = false;
    const trace: FrameTrace = {
      frames: 0,
      detachedFrames: 0,
      dots: [],
      visibility(next) {
        hidden = next;
        document.dispatchEvent(new Event("visibilitychange"));
      },
    };
    Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
    Object.defineProperty(window, "__ambientTrace", { value: trace });
    const original = CanvasRenderingContext2D.prototype.clearRect;
    CanvasRenderingContext2D.prototype.clearRect = function (x, y, width, height) {
      if (this.canvas.matches(".te-ambient__particles")) {
        trace.frames++;
        trace.dots = [];
        if (!this.canvas.isConnected) trace.detachedFrames++;
      }
      original.call(this, x, y, width, height);
    };
    const draw = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (...args: unknown[]) {
      if (this.canvas.matches('[data-ambient-preset="menu"] canvas')) {
        trace.dots.push({ x: Number(args[1]), y: Number(args[2]), alpha: this.globalAlpha });
      }
      Reflect.apply(draw, this, args);
    };
  });
}

const frames = (page: Page) => page.evaluate(() => window.__ambientTrace.frames);

const ambient = (page: Page) => page.locator(".te-ambient");
const menuSettings = (page: Page) => page.getByRole("button", { name: "Settings", exact: true });
const mainMenu = (page: Page) => page.getByRole("button", { name: "Main Menu", exact: true });
const level = (page: Page) => page.getByLabel("Environmental Effects");

test.describe("Phase 8.5 desktop atmosphere", () => {
  test.use({ reducedMotion: "no-preference", viewport: { width: 1366, height: 768 } });

  test("renders the menu and both faction environments, resizes, and pauses cleanly", async ({ page }, info) => {
    await traceCanvas(page);
    await page.goto("/?rules=v2&seed=2");
    await expect(ambient(page)).toHaveAttribute("data-ambient-preset", "menu");
    await expect(ambient(page)).toHaveAttribute("data-ambient-level", "high");
    await expect(ambient(page)).toHaveAttribute("data-ambient-budget", "30");
    await expect(ambient(page)).toHaveAttribute("aria-hidden", "true");
    await expect(ambient(page)).toHaveCSS("pointer-events", "none");
    await expect.poll(() => frames(page)).toBeGreaterThan(2);
    const dots = () => page.evaluate(() => {
      const samples = window.__ambientTrace.dots;
      return [samples[0]!, samples[2]!, samples[3]!];
    });
    const initial = await dots();
    const deltas = async () => (await dots()).map((dot, i) => ({
      x: dot.x - initial[i]!.x,
      y: dot.y - initial[i]!.y,
      alpha: dot.alpha - initial[i]!.alpha,
    }));
    expect(initial.every(Boolean)).toBe(true);
    await expect.poll(async () => (await deltas()).filter((d) =>
      Math.hypot(d.x, d.y) > 0.1 && Math.abs(d.alpha) > 0.001).length).toBeGreaterThan(1);
    expect(new Set((await deltas()).map((d) => d.alpha.toFixed(4))).size).toBeGreaterThan(1);
    await page.screenshot({ path: info.outputPath("menu.png") });

    const before = await ambient(page).locator("canvas").getAttribute("width");
    await page.setViewportSize({ width: 1040, height: 700 });
    await expect(ambient(page).locator("canvas")).not.toHaveAttribute("width", before!);
    const paused = await page.evaluate(() => {
      const trace = window.__ambientTrace;
      trace.visibility(true);
      return trace.frames;
    });
    await expect(ambient(page)).toHaveAttribute("data-ambient-paused", "true");
    await expect(ambient(page).locator(".te-ambient__light")).toHaveCSS("animation-play-state", "paused");
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    expect(await frames(page)).toBe(paused);
    await page.evaluate(() => window.__ambientTrace.visibility(false));
    await expect.poll(() => frames(page)).toBeGreaterThan(paused);

    await page.getByTestId("play").click();
    await expect(ambient(page)).toHaveAttribute("data-ambient-preset", "factions");
    await expect(ambient(page).locator("canvas")).toHaveCount(1);
    await expect(ambient(page).locator("[data-ambient-zone=emerald]")).toBeVisible();
    await expect(ambient(page).locator("[data-ambient-zone=violet][data-mist=dark]")).toBeVisible();
    await page.getByTestId("faction-SHADOW").check();
    await expect(page.getByTestId("faction-SHADOW")).toBeChecked();
    await page.screenshot({ path: info.outputPath("factions.png") });
    await mainMenu(page).last().click();
    await page.getByTestId("open-deck-builder").click();
    await expect(ambient(page)).toHaveAttribute("data-ambient-preset", "deck");
    await expect(ambient(page)).toHaveAttribute("data-ambient-budget", "10");
    await expect(page.getByRole("searchbox", { name: "Search" })).toBeVisible();
    await mainMenu(page).click();
    await menuSettings(page).click();
    await expect(ambient(page)).toHaveCount(0);
    expect(await page.evaluate(() => window.__ambientTrace.detachedFrames)).toBe(0);
  });

  test("persists Low and Off and honors both reduced-motion preferences", async ({ page }) => {
    await traceCanvas(page);
    await page.goto("/?rules=v2");
    await menuSettings(page).click();
    await level(page).selectOption("low");
    await mainMenu(page).click();
    await expect(ambient(page)).toHaveAttribute("data-ambient-budget", "11");
    await page.reload();
    await expect(ambient(page)).toHaveAttribute("data-ambient-level", "low");

    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(ambient(page)).toHaveCount(0);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await expect(ambient(page)).toHaveAttribute("data-ambient-level", "low");

    await menuSettings(page).click();
    await page.getByLabel("Reduced motion").check();
    await mainMenu(page).click();
    await expect(ambient(page)).toHaveCount(0);
    await menuSettings(page).click();
    await expect(level(page)).toHaveValue("low");
    await page.getByLabel("Reduced motion").uncheck();
    await level(page).selectOption("off");
    await mainMenu(page).click();
    await page.reload();
    await expect(ambient(page)).toHaveCount(0);
    expect(await frames(page)).toBe(0);
    await expect(page.locator(".te-scene-art img")).toBeVisible();
  });
});

test.describe("Phase 8.5 mobile atmosphere", () => {
  test.use({ reducedMotion: "no-preference", viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("uses the mobile budget and keeps battle controls and sprites usable", async ({ page }, info) => {
    await page.goto("/?rules=v2&seed=2");
    await expect(ambient(page)).toHaveAttribute("data-ambient-budget", "9");
    await page.getByTestId("play").tap();
    await expect(ambient(page)).toHaveAttribute("data-ambient-budget", "10");
    await page.getByTestId("choose-deck").tap();
    let releaseArtwork = () => {};
    const artwork = "**/artworks/battlefields/between-the-realms-mobile.webp";
    const held = new Promise<void>((release) => { releaseArtwork = release; });
    await page.route(artwork, async (route) => { await held; await route.fallback(); }, { times: 1 });
    await page.getByTestId("start-match").tap();
    try {
      await expect(ambient(page)).toHaveAttribute("data-ambient-preset", "loading");
    } finally {
      releaseArtwork();
    }
    await expect(ambient(page)).toHaveAttribute("data-ambient-preset", "battle");
    await expect(ambient(page)).toHaveAttribute("data-ambient-budget", "6");
    await page.getByTestId("battle-settings").tap();
    await expect(level(page)).toHaveValue("low");
    await page.getByLabel("Cinematic Ability Reveals").uncheck();
    await page.getByLabel("Combat playback").selectOption("slow");
    await level(page).selectOption("high");
    await expect(ambient(page)).toHaveAttribute("data-ambient-budget", "9");
    await page.getByRole("button", { name: "Close settings" }).tap();
    await inspectForDeployment(page, page.locator('[data-testid^="hand-card-"][data-definition-id="TE-027"]'), true);
    await page.getByTestId("deploy-lane-0").tap();
    await expect(page.getByTestId("lock-turn")).toBeEnabled();
    await page.screenshot({ path: info.outputPath("battlefield.png") });
    await page.getByTestId("lock-turn").tap();
    await expect(page.getByTestId("sprite-effect-damage-impact").first()).toBeVisible();
    await page.getByTestId("skip-resolution").tap();
    await expect(page.getByTestId("turn-indicator")).toHaveText("2 / 6");

    await page.getByTestId("battle-settings").tap();
    await level(page).selectOption("off");
    await expect(ambient(page)).toHaveCount(0);
    await expect(page.getByLabel("Combat playback")).toHaveValue("slow");
    await level(page).selectOption("high");
    await page.getByRole("button", { name: "Close settings" }).tap();
    await page.getByTestId("concede").tap();
    await page.getByTestId("confirm-concede").tap();
    await expect(page.getByTestId("results-headline")).toHaveText("Defeat");
    await expect(ambient(page)).toHaveAttribute("data-ambient-preset", "defeat");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath("defeat.png") });
  });
});
