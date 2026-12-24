import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true });

test("persists settings and completes a Shadow starter match at 320px", async ({ page }) => {
  await page.goto("/?rules=v2&seed=2");
  await page.getByRole("button", { name: "Settings", exact: true }).tap();
  await page.getByLabel("Combat playback").selectOption("instant");
  await page.getByLabel("Reduced motion").check();
  await page.getByLabel("Cinematic Ability Reveals").uncheck();
  await page.getByTestId("mirror-toggle").check();
  await page.getByRole("slider", { name: "Master volume" }).press("ArrowDown");
  await page.getByRole("slider", { name: "Music volume" }).press("ArrowUp");
  await page.getByRole("slider", { name: "Sound effects volume" }).press("ArrowDown");
  await page.reload();
  await page.getByRole("button", { name: "Settings", exact: true }).tap();
  await expect(page.getByLabel("Combat playback")).toHaveValue("instant");
  await expect(page.getByLabel("Reduced motion")).toBeChecked();
  await expect(page.getByLabel("Cinematic Ability Reveals")).not.toBeChecked();
  await expect(page.getByTestId("mirror-toggle")).toBeChecked();
  await expect(page.getByRole("slider", { name: "Master volume" })).toHaveValue("69");
  await expect(page.getByRole("slider", { name: "Music volume" })).toHaveValue("36");
  await expect(page.getByRole("slider", { name: "Sound effects volume" })).toHaveValue("64");
  await expect(page.locator("html")).toHaveAttribute("data-reduced-motion", "true");
  await page.getByRole("button", { name: "Main Menu", exact: true }).tap();
  await page.getByTestId("play").tap();
  await page.getByTestId("faction-SHADOW").check();
  await page.getByTestId("choose-deck").tap();
  await expect(page.getByRole("heading", { name: "The Awakening Starter" })).toBeVisible();
  await page.getByTestId("start-match").tap();
  await expect(page.getByTestId("battlefield")).toHaveAttribute("data-side", "SHADOW");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

  for (let turn = 1; turn <= 6; turn++) {
    await expect(page.getByTestId("turn-indicator")).toHaveText(`${turn} / 6`);
    const pass = page.getByTestId("lock-turn");
    await expect(pass).toBeInViewport();
    if (turn === 1) {
      await pass.evaluate((button: HTMLButtonElement) => {
        button.click();
        button.click();
      });
    } else {
      await pass.tap();
    }
  }
  await expect(page.getByTestId("results-headline")).toHaveText("Defeat");
  await expect(page.getByTestId("result-artwork")).toHaveAttribute("src", /defeat/);
  await page.getByTestId("rematch").tap();
  await expect(page.getByTestId("turn-indicator")).toHaveText("1 / 6");
  await page.getByTestId("concede").tap();
  await page.getByTestId("confirm-concede").tap();
  await expect(page.getByTestId("results-reason")).toHaveText("You conceded the match.");
  await page.getByTestId("results-home").tap();
  await expect(page.getByTestId("play")).toHaveText("Play");
});

test("a missing battle module leaves a working route back to setup", async ({ page }) => {
  await page.goto("/?rules=v2&seed=2");
  await page.route("**/assets/BattleScreen-*.js", (route) => route.abort());
  await page.getByTestId("play").tap();
  await page.getByTestId("choose-deck").tap();
  await page.getByTestId("start-match").tap();
  await expect(page.getByRole("heading", { name: "Battlefield unavailable" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Reload game" })).toBeVisible();
  await expect(page.getByTestId("battlefield")).toHaveCount(0);
  await page.getByRole("button", { name: "Back to setup" }).tap();
  await expect(page.getByRole("heading", { name: "Choose your faction" })).toBeVisible();
});
