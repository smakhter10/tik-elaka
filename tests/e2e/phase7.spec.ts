import { expect, test, type Page } from "@playwright/test";
import { inspectForDeployment } from "./inspectHand";

async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

async function chooseDeck(page: Page) {
  await page.getByTestId("play").click();
  await page.getByTestId("choose-deck").click();
}

test("returns from the deck editor to match setup with the newly saved deck", async ({ page }) => {
  await page.goto("/?rules=v2&seed=2");
  await chooseDeck(page);
  await page.getByRole("button", { name: "Manage decks", exact: true }).click();
  await expect(page.getByTestId("deck-start-match")).toBeInViewport({ ratio: 1 });
  await page.getByLabel("Deck name").fill("Practice Echoes");
  await page.getByRole("button", { name: "Save Deck", exact: true }).click();
  await page.getByRole("button", { name: "Back to match setup", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Practice Echoes", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "The Awakening Starter", exact: true })).toBeVisible();
  await page.getByTestId("start-match").click();
  await expect(page.getByTestId("turn-indicator")).toHaveText("1 / 6");
});

for (const mobile of [false, true]) {
  test.describe(mobile ? "Phase 7 mobile" : "Phase 7 desktop", () => {
    test.use({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 768 },
      hasTouch: mobile,
      isMobile: mobile,
    });

    test("branded screens, library filters, settings, and Shadow match setup", async ({ page }, info) => {
      await page.goto("/?rules=v2&seed=2");
      const capture = async (screen: string) => {
        await noOverflow(page);
        await page.screenshot({ path: info.outputPath(`${screen}.png`) });
      };
      const menuArt = page.locator(".te-menu picture img");
      await expect.poll(() => menuArt.evaluate((img: HTMLImageElement) => img.currentSrc)).toContain(mobile ? "main-menu-mobile" : "main-menu-desktop");
      await expect(page).toHaveTitle("Tin Elaka: The Shadow War");
      await expect(page.locator("link[rel=icon]").first()).toHaveAttribute("href", /favicon/);
      await capture("main-menu");

      await page.getByRole("button", { name: "Settings", exact: true }).click();
      await page.getByLabel("Combat playback").selectOption("fast");
      await page.getByLabel("Reduced motion").check();
      await page.getByLabel("Show combat log control").uncheck();
      await expect(page.locator("html")).toHaveAttribute("data-reduced-motion", "true");
      await capture("settings");
      await page.getByRole("button", { name: "Main Menu", exact: true }).click();

      await page.getByRole("button", { name: "How to Play" }).click();
      await expect(page.getByText(/Both sides' pools resolve simultaneously/)).toBeVisible();
      await capture("how-to-play");
      await page.getByRole("button", { name: "Main Menu", exact: true }).click();

      await page.getByTestId("open-deck-builder").click();
      await expect(page.locator(".te-pool-card")).toHaveCount(36);
      await page.locator(".te-pool-card").nth(0).locator("img.te-char-card__art").evaluate((img: HTMLImageElement) => img.decode());
      await page.locator(".te-pool-card").nth(1).locator("img.te-char-card__art").evaluate((img: HTMLImageElement) => img.decode());
      await capture("collection");
      await page.getByRole("searchbox", { name: "Search" }).fill("Fizaan");
      const card = page.getByTestId("pool-card-TE-041");
      await expect(card).toBeVisible();
      const art = card.locator("img.te-char-card__art");
      await expect(art).toHaveAttribute("src", /guardian.*fizaan/);
      await page.getByRole("button", { name: "Shadow", exact: true }).click();
      await expect(art).toHaveAttribute("src", /shadow.*fizaan_shadow/);
      if (mobile) await page.getByRole("button", { name: "Filters", exact: true }).click();
      await page.getByLabel("Energy", { exact: true }).selectOption("2");
      await expect(card).toHaveCount(0);
      await page.getByLabel("Energy", { exact: true }).selectOption("3");
      await card.getByTestId("details-TE-041").click();
      await expect(page.getByTestId("card-detail-modal")).toContainText("River Cutter");
      await page.getByRole("button", { name: "Close card details" }).click();
      await page.getByRole("button", { name: "Main Menu", exact: true }).click();

      await page.getByTestId("play").click();
      await expect(page.locator(".te-faction-card__art")).toHaveCount(2);
      await page.getByTestId("faction-SHADOW").check();
      await capture("factions");
      await page.getByTestId("choose-deck").click();
      await expect(page.getByRole("heading", { name: "The Awakening Starter" })).toBeVisible();
      await capture("deck-selection");

      let releaseArtwork = () => {};
      const held = new Promise<void>((resolve) => { releaseArtwork = resolve; });
      await page.route("**/between-the-realms-*.webp", async (route) => {
        await held;
        await route.fallback();
      });
      await page.getByTestId("start-match").click();
      await expect(page.getByTestId("match-loading")).toBeVisible();
      await expect.poll(() => page.locator(".te-loading > img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
      await capture("loading");
      releaseArtwork();
      await expect(page.getByTestId("battlefield")).toHaveAttribute("data-side", "SHADOW");
      await expect(page.getByRole("button", { name: "Combat log", exact: true })).toHaveCount(0);
      await page.getByTestId("battle-settings").click();
      await expect(page.getByLabel("Combat playback")).toHaveValue("fast");
      await expect(page.getByLabel("Reduced motion")).toBeChecked();
      await page.getByRole("button", { name: "Close settings" }).click();

      await page.getByTestId("concede").click();
      await page.getByTestId("confirm-concede").click();
      await expect(page.getByTestId("results-headline")).toHaveText("Defeat");
      await expect(page.getByTestId("result-artwork")).toHaveAttribute("src", /defeat/);
      await capture("defeat");
      await page.getByTestId("results-home").click();
      await expect(page.getByTestId("play")).toHaveText("Play");
    });
  });
}

test("loads both legacy faction decks and deletes a named deck only after confirmation", async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem("tin-elaka.decks.v1")) return;
    localStorage.setItem("tin-elaka.decks.v1", JSON.stringify({
      GUARDIAN: ["TE-001", "TE-002", "TE-004", "TE-005", "TE-006", "TE-009", "TE-017", "TE-018", "TE-020", "TE-021", "TE-022", "TE-024"],
      SHADOW: ["TE-027", "TE-028", "TE-029", "TE-031", "TE-032", "TE-033", "TE-037", "TE-038", "TE-039", "TE-040", "TE-041", "TE-042"],
    }));
  });
  await page.goto("/?rules=v2");
  await page.getByTestId("open-deck-builder").click();
  const saved = page.getByLabel("Saved deck");
  await expect(saved).toHaveValue("legacy-GUARDIAN");
  await expect(saved.locator("option")).toContainText(["Open a saved deck", "Saved Guardian Deck", "Saved Shadow Deck"]);
  await page.getByRole("button", { name: "Delete Deck" }).click();
  await page.getByRole("button", { name: "Keep Deck" }).click();
  await expect(saved).toHaveValue("legacy-GUARDIAN");
  await page.getByRole("button", { name: "Delete Deck" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete Deck" }).click();
  await expect(saved.locator("option")).toContainText(["Open a saved deck", "Saved Shadow Deck"]);
  await page.reload();
  await page.getByTestId("open-deck-builder").click();
  await expect(saved.locator("option")).toContainText(["Open a saved deck", "Saved Shadow Deck"]);
});

test("a missing setup image permits recovery without a stuck loading screen", async ({ page }) => {
  await page.goto("/?rules=v2");
  await chooseDeck(page);
  await page.route("**/between-the-realms-*.webp", (route) => route.abort());
  await page.getByTestId("start-match").click();
  await expect(page.getByRole("heading", { name: "Artwork unavailable" })).toBeVisible();
  await page.unroute("**/between-the-realms-*.webp");
  await page.getByRole("button", { name: "Continue to battlefield" }).click();
  await expect(page.getByTestId("turn-indicator")).toHaveText("1 / 6");
});

const outcomes = [
  {
    seed: 2, name: "Victory", plays: [[1,"TE-027",0],[2,"TE-048",0],[3,"TE-017",1],[4,"TE-040",0],[5,"TE-052",1],[5,"TE-054",0],[6,"TE-031",0],[6,"TE-032",2]],
    scores: [[8,6],[5,6],[4,0]],
  },
  {
    seed: 5, name: "Draw", plays: [[1,"TE-048",0],[2,"TE-039",1],[3,"TE-032",0],[4,"TE-040",1],[5,"TE-052",1],[5,"TE-054",1],[6,"TE-001",1],[6,"TE-027",2]],
    scores: [[0,7],[13,10],[1,1]],
  },
] as const;

for (const { seed, name, plays, scores } of outcomes) {
  test(`uses ${name} artwork and authoritative final HP (seed ${seed})`, async ({ page }, info) => {
    await page.goto(`/?rules=v2&seed=${seed}`);
    await chooseDeck(page);
    await page.getByTestId("start-match").click();
    for (let turn = 1; turn <= 6; turn++) {
      await expect(page.getByTestId("turn-indicator")).toHaveText(`${turn} / 6`);
      for (const [, id, lane] of plays.filter(([at]) => at === turn)) {
        await inspectForDeployment(page, page.locator(`[data-testid^="hand-card-"][data-definition-id="${id}"]`));
        await page.getByTestId(`deploy-lane-${lane}`).click();
      }
      await page.getByTestId("lock-turn").click();
    }
    await expect(page.getByTestId("results-headline")).toHaveText(name);
    await expect(page.getByTestId("result-artwork")).toHaveAttribute("src", new RegExp(name.toLowerCase()));
    for (const [lane, [guardian, shadow]] of scores.entries()) {
      await expect(page.getByTestId(`result-lane-${lane}-g-score`)).toHaveText(String(guardian));
      await expect(page.getByTestId(`result-lane-${lane}-s-score`)).toHaveText(String(shadow));
    }
    await noOverflow(page);
    await page.screenshot({ path: info.outputPath(`${name.toLowerCase()}.png`) });
  });
}
