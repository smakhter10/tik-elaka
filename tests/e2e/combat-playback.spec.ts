import { expect, test } from "@playwright/test";
import { inspectForDeployment } from "./inspectHand";

test("keeps all 24 fixed slots centered on small and wide battlefields", async ({ page }) => {
  await page.goto("/battlefield-preview.html?scenario=full-24");
  await expect(page.locator(".bf-slot--unit")).toHaveCount(24);
  for (const [width, height] of [[1366, 768], [1440, 900], [1920, 1080], [390, 844], [360, 640], [320, 568], [844, 390]]) {
    await page.setViewportSize({ width, height });
    const phone = width <= 720 || (width <= 950 && height <= 500);
    const fits = await page.locator(".bf-zone__grid").evaluateAll((grids, minimumWidth) => grids.every((grid) => {
      const zone = grid.getBoundingClientRect();
      const location = grid.closest(".bf-lane")!.querySelector(".bf-lane__location")!.getBoundingClientRect();
      const cell = grid.firstElementChild!.getBoundingClientRect();
      return Math.abs(zone.x + zone.width / 2 - location.x - location.width / 2) < 1 &&
        cell.width >= minimumWidth && getComputedStyle(grid).gridTemplateColumns.split(" ").length === 2 &&
        (zone.bottom <= location.top || zone.top >= location.bottom);
    }), phone ? 43 : 30);
    expect(fits, `${width}×${height}`).toBe(true);
    if (width >= 1000) {
      const location = await page.getByTestId("location-0").boundingBox();
      expect(location?.width).toBeGreaterThanOrEqual(width === 1920 ? 320 : 280);
    }
    if (phone) {
      const location = await page.getByTestId("location-0").boundingBox();
      expect(location?.height).toBeLessThanOrEqual(108);
      await expect(page.getByTestId("lock-turn")).toBeInViewport({ ratio: 1 });
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});
for (const mobile of [false, true]) {
  const size = mobile ? { width: 390, height: 844 } : { width: 1366, height: 768 };
  test.describe(mobile ? "mobile combat playback" : "desktop combat playback", () => {
    test.use({ viewport: size, hasTouch: mobile, isMobile: mobile, reducedMotion: "no-preference" });

    test("shows pools and actual impacts over deployed artwork, then permits skipping", async ({ page }, info) => {
      // Seed 2 gives both factions an Energy 1 opening play. Shadow picks lane 0.
      const seed = 2;
      const cardId = "c2";
      const lane = 0;
      await page.goto(`/?rules=v2&seed=${seed}`);
      await page.getByTestId("play").click();
      await page.getByTestId("choose-deck").click();
      await page.getByTestId("start-match").click();
      const background = page.getByTestId(mobile ? "battlefield-bg-mobile" : "battlefield-bg-desktop");
      await expect(background).toBeVisible();
      await expect.poll(() => background.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
      await expect(page.locator(".bf-hud .bf-emblem").first()).toHaveAttribute("src", /alokjoti-emblem/);
      await expect(page.getByRole("button", { name: "Combat log" })).toBeInViewport();

      await page.getByTestId("battle-settings").click();
      await page.getByLabel("Cinematic Ability Reveals").uncheck();
      await page.getByLabel("Combat playback").selectOption("slow");
      await page.getByRole("button", { name: "Close settings" }).click();

      const handCard = page.getByTestId(`hand-card-${cardId}`);
      const target = page.getByTestId(`deploy-lane-${lane}`);
      if (mobile) {
        await inspectForDeployment(page, handCard, true);
        await target.tap();
      } else {
        await inspectForDeployment(page, handCard);
        await target.click();
      }
      await page.getByTestId("lock-turn").click();
      const pools = page.getByLabel("Basic attack pools");
      await expect(pools).toContainText("Guardian");
      await expect(pools).toContainText("Shadow");
      await expect(page.getByTestId("lane-0")).toHaveAttribute("data-combat-focus", "true");
      await expect(page.locator('.bf-strikes i')).toHaveCount(2);
      await expect(page.locator(".bf-unit-float [data-kind='damage']").first()).toBeVisible();
      await expect(page.getByTestId("sprite-effect-damage-impact").first()).toBeVisible();
      const deployed = page.locator(".bf-slot--unit .te-char-card").first();
      await expect(deployed.locator(".te-stat-badge--power")).toBeVisible();
      await expect(deployed.locator(".te-stat-badge--hp")).toBeVisible();
      const cost = deployed.locator(".te-char-card__energy");
      if (mobile) await expect(cost).toBeHidden();
      else await expect(cost).toBeVisible();
      await expect(page.locator(".bf-hand__card .te-char-card__energy").first()).toBeVisible();
      await page.screenshot({ path: info.outputPath("combat-impact.png") });

      const skip = page.getByTestId("skip-resolution");
      await expect(skip).toBeInViewport();
      await skip.click();
      await expect(page.getByTestId("turn-indicator")).toContainText("2 / 6");
      await expect(page.getByTestId("sprite-effect-damage-impact")).toHaveCount(0);
      await page.getByRole("button", { name: "Combat log" }).click();
      const log = page.getByTestId("combat-log");
      await expect(log).toContainText("Guardian basic attack pool");
      await expect(log).toContainText("Shadow basic attack pool");
      await expect(log).toContainText("basic combat damage");
      await expect(log).not.toContainText("Shadow drew");
    });
  });
}
