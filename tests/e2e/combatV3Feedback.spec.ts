import { expect, test } from "@playwright/test";
import { inspectForDeployment } from "./inspectHand";

test.use({ reducedMotion: "no-preference" });

test("links Shadow Tahsaan to the older attacker before the normal pool", async ({ page }) => {
  await page.goto("/?seed=3");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByLabel("Combat playback").selectOption("slow");
  await page.getByRole("button", { name: "Main Menu", exact: true }).click();
  await page.getByTestId("play").click();
  await page.getByTestId("faction-SHADOW").check();
  await page.getByTestId("choose-deck").click();
  await page.getByTestId("start-match").click();
  const card = (id: string) => page.locator(`[data-testid^="hand-card-"][data-definition-id="${id}"]`);
  expect(await inspectForDeployment(page, card("TE-027"))).toBe(true);
  await page.getByTestId("deploy-lane-2").click();
  for (const turn of [1, 2]) {
    await expect(page.getByTestId("turn-indicator")).toHaveText(`${turn} / 6`);
    await page.getByTestId("lock-turn").click();
    await page.getByTestId("skip-resolution").click();
  }
  expect(await inspectForDeployment(page, card("TE-017"))).toBe(true);
  await page.getByTestId("deploy-lane-2").click();
  await page.getByTestId("lock-turn").click();
  await expect(page.getByTestId("ability-spotlight").filter({ hasText: "Echo of the Fallen" })).toBeVisible();
  await expect(page.locator('.bf-effect-link[data-effect="reactivation"]')).toBeAttached();
  await expect(page.locator('.bf-unit-float [data-kind="reactivate"]')).toHaveText("ATTACKS AGAIN");
  await expect(page.locator('[data-reactivated="true"]')).toBeVisible();
  await expect(page.getByTestId("basic-attack-pools")).toContainText("Shadow 5 ATK");
  await page.getByTestId("skip-resolution").click();
  await expect(page.getByTestId("turn-indicator")).toHaveText("4 / 6");
  await expect(page.locator('.bf-effect-link, [data-reactivated="true"]')).toHaveCount(0);
});

for (const touch of [false, true]) {
  test.describe(touch ? "touch battlefield" : "desktop battlefield", () => {
    test.use({
      reducedMotion: "no-preference",
      ...(touch ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
        : { viewport: { width: 1536, height: 864 } }),
    });

    test("shows Bonbibi's V3 spotlight and card shield, then skips and resets on rematch", async ({ page }) => {
      await page.goto("/?seed=9");
      await page.getByTestId("play").click();
      await page.getByTestId("choose-deck").click();
      await page.getByTestId("start-match").click();
      const board = page.getByTestId("battlefield");
      const turn = page.getByTestId("turn-indicator");
      const lock = page.getByTestId("lock-turn");
      for (let i = 1; i < 6; i++) {
        await expect(turn).toHaveText(`${i} / 6`);
        await lock.click();
        await page.getByTestId("skip-resolution").click();
      }
      await expect(turn).toHaveText("6 / 6");
      const leader = board.locator('[data-testid^="hand-card-"][data-definition-id="TE-001"]');
      expect(await inspectForDeployment(page, leader, touch)).toBe(true);
      await board.locator('[data-testid^="deploy-lane-"]:enabled').first().click();
      // Sample the short-lived protection treatment together in one browser frame.
      const protectedFrame = page.waitForFunction(() => {
        const shield = document.querySelector('.bf [data-full-shield="true"]');
        const body = shield?.parentElement?.querySelector(".te-char-card__body");
        const badge = shield?.querySelector('img[alt="Full Shield"]');
        const cue = document.querySelector('.bf-unit-float [data-kind="protection"]');
        if (!body || !badge?.getClientRects().length || !cue?.getClientRects().length) return false;
        return getComputedStyle(body, "::after").backgroundImage;
      });
      await lock.click();
      const focus = page.getByTestId("ability-spotlight").filter({ hasText: "Sanctuary of the Forest" });
      await expect(focus).toBeVisible();
      await expect(focus).toContainText(/Protected/i);
      const rect = await focus.locator("aside").boundingBox();
      expect(rect?.x).toBeGreaterThanOrEqual(0);
      expect(rect!.x + rect!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
      const overlay = await (await protectedFrame).jsonValue();
      expect(overlay).toContain("linear-gradient");
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize()!.width);
      await page.getByTestId("skip-resolution").click();
      await expect(page.getByTestId("results-headline")).toHaveText(/Victory|Defeat|Draw/);
      await page.getByTestId("rematch").click();
      await expect(turn).toHaveText("1 / 6");
      await expect(board.locator('[data-full-shield="true"], [data-testid="ability-spotlight"], .bf-effect-link')).toHaveCount(0);
    });
  });
}
