import { expect, test, type Locator } from "@playwright/test";
import { inspectForDeployment } from "./inspectHand";

async function expectThemed(dialog: Locator) {
  await expect(dialog).toBeInViewport({ ratio: 1 });
  await expect(dialog).toHaveCSS("color-scheme", "dark");
  await expect(dialog.getByRole("heading", { level: 2 })).toHaveCSS("font-family", /Bangers/);
  await expect(dialog).toHaveCSS("font-family", /Space Grotesk/);
  await expect(dialog).toHaveCSS("background-image", /linear-gradient/);
}

for (const mobile of [false, true]) {
  test.describe(mobile ? "Mobile panels" : "Desktop panels", () => {
    test.use({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 768 },
      hasTouch: mobile,
      isMobile: mobile,
    });

    test("styles both inspectors, combat history, and concede confirmation", async ({ page }, info) => {
      await page.goto("/?rules=v2&seed=2");
      await page.getByTestId("play").click();
      await page.getByTestId("choose-deck").click();
      await page.getByTestId("start-match").click();

      const location = page.getByRole("button", { name: /Location details for/ }).first();
      await location.click();
      const inspector = page.getByTestId("inspector-modal");
      await expectThemed(inspector);
      await expect(inspector).toContainText("Revealed on turn 1");
      await expect(inspector.locator(".te-inspector__art")).toBeVisible();
      await page.screenshot({ path: info.outputPath("location-inspector.png") });
      await page.keyboard.press("Escape");
      await expect(inspector).toHaveCount(0);
      if (!mobile) await expect(location).toBeFocused();

      await inspectForDeployment(page, page.locator('[data-testid^="hand-card-"][data-definition-id="TE-027"]'));
      await page.getByTestId("deploy-lane-0").click();
      await page.getByTestId("lock-turn").click();
      await expect(page.getByTestId("turn-indicator")).toHaveText("2 / 6");
      await page.locator('.bf-zone--player [data-testid^="unit-"][data-definition-id="TE-027"]').click();
      await expectThemed(inspector);
      await expect(inspector).toContainText("Ayman Shikkha");
      await expect(inspector).toContainText("Current HP");
      await inspector.getByRole("button", { name: "Close dialog" }).click();

      await page.getByRole("button", { name: "Combat log", exact: true }).click();
      const combatLog = page.getByTestId("combat-log");
      await expectThemed(combatLog);
      await expect(combatLog.locator('[data-actor="GUARDIAN"]').first()).toBeVisible();
      await page.screenshot({ path: info.outputPath("combat-log.png") });
      await combatLog.getByRole("button", { name: "Close dialog" }).click();

      await page.getByTestId("concede").click();
      const concede = page.getByTestId("concede-dialog");
      await expectThemed(concede);
      await expect(concede.getByTestId("cancel-concede")).toBeFocused();
      await page.screenshot({ path: info.outputPath("concede.png") });
      await concede.getByTestId("confirm-concede").click();

      await expect(page.getByTestId("results-headline")).toHaveText("Defeat");
      await page.locator(".te-result-log summary").click();
      await expect(page.getByTestId("event-log")).toHaveCSS("color-scheme", "dark");
    });
  });
}
