import { expect, test } from "@playwright/test";
import { holdForDetails, inspectForDeployment } from "./inspectHand";

const guardianStarter = ["TE-027", "TE-048", "TE-031", "TE-039", "TE-054", "TE-017",
  "TE-052", "TE-032", "TE-042", "TE-040", "TE-037", "TE-001"];

test("Guardian V3 flags and repairs a legacy deck, then plays six turns and rematches", async ({ page }) => {
  const legacy = [...guardianStarter.slice(0, -1), "TE-002"];
  await page.addInitScript((cards) => {
    if (localStorage.getItem("tin-elaka.decks.v1")) return;
    localStorage.setItem("tin-elaka.decks.v1", JSON.stringify({ GUARDIAN: cards, SHADOW: cards }));
  }, legacy);
  await page.goto("/?seed=2");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByLabel("Combat playback").selectOption("instant");
  await page.getByRole("button", { name: "Main Menu", exact: true }).click();
  await page.getByTestId("play").click();
  await expect(page.getByText("Combat V3 practice", { exact: false })).toBeVisible();
  await page.getByTestId("choose-deck").click();
  await expect(page.getByTestId("start-match")).toBeDisabled();
  await expect(page.getByRole("status")).toContainText("Chhayaraj is unavailable for Guardian");
  await page.getByRole("button", { name: "Manage decks" }).click();
  await expect(page.locator('[data-testid^="pool-card-"]')).toHaveCount(35);
  await expect(page.getByTestId("pool-card-TE-002")).toHaveCount(0);
  await expect(page.getByTestId("deck-card-TE-002")).toContainText("Unavailable");
  await page.getByTestId("details-TE-001").click();
  const bonbibi = page.getByTestId("card-detail-modal");
  await expect(bonbibi).toContainText("Sanctuary of the Forest");
  for (const stat of ["Energy 6", "Attack 0", "Health 2 of 2"]) {
    await expect(bonbibi.getByRole("img", { name: stat, exact: true }).first()).toBeVisible();
  }
  await page.getByRole("button", { name: "Close card details" }).click();
  await page.getByTestId("details-TE-017").click();
  await expect(page.getByTestId("card-detail-modal")).toContainText("Celestial Chorus");
  await page.getByRole("button", { name: "Close card details" }).click();
  await page.getByTestId("deck-remove-TE-002").click();
  await page.getByTestId("add-TE-001").click();
  await page.getByRole("button", { name: "Save Deck", exact: true }).click();
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("tin-elaka.deck-library.v1")!));
  expect(stored.decks.find((deck: { id: string }) => deck.id === "legacy-GUARDIAN").cards).toEqual(guardianStarter);
  expect(stored.decks.find((deck: { id: string }) => deck.id === "legacy-SHADOW").cards).toEqual(legacy);
  await page.getByRole("button", { name: "Back to match setup" }).click();
  await page.getByTestId("start-match").click();

  const observed: number[] = [];
  for (let turn = 1; turn <= 6; turn++) {
    await expect(page.getByTestId("turn-indicator")).toHaveText(`${turn} / 6`);
    if (turn === 1) {
      const first = page.locator('[data-testid^="hand-card-"][data-definition-id="TE-027"]');
      await expect(first).toBeVisible();
      const hand = (await first.boundingBox())!;
      const target = (await page.getByTestId("location-1").boundingBox())!;
      await page.mouse.move(hand.x + hand.width / 2, hand.y + hand.height / 2);
      await page.mouse.down();
      await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 12 });
      await page.mouse.up();
      await expect(page.getByTestId("queue-summary")).toContainText("1 card");
      const energy = page.locator('[data-testid="energy-medallion"][data-side="GUARDIAN"]');
      await expect(energy.getByRole("img", { name: "Energy: 0 of 1 remaining" })).toBeVisible();
      await page.getByRole("button", { name: /Return to hand\. Ayman Shikkha/i }).click();
      await expect(page.getByTestId("queue-summary")).toContainText("0 cards");
      await expect(energy.getByRole("img", { name: "Energy: 1 of 1 remaining" })).toBeVisible();
      await inspectForDeployment(page, first);
      await page.getByTestId("deploy-lane-1").click();
    }
    observed.push(await page.getByTestId("lock-turn").evaluate((button: HTMLButtonElement) => {
      const started = performance.now();
      button.click();
      return performance.now() - started;
    }));
  }
  await expect(page.getByTestId("results-headline")).toHaveText(/Victory|Defeat|Draw/);
  await page.getByTestId("rematch").click();
  await expect(page.getByTestId("turn-indicator")).toHaveText("1 / 6");
  console.info("Desktop V3 lock handler ms", observed.map((ms) => ms.toFixed(1)).join(", "));
});

const finalCases = [
  { seed: 2, outcome: "Victory", reason: "Guardian claimed 2 locations.", scores: [[7, 6], [0, 2], [6, 0]],
    plays: [[1,"TE-027",0],[2,"TE-048",0],[3,"TE-017",2],[4,"TE-040",0],[5,"TE-032",2],[5,"TE-054",1],[6,"TE-031",0],[6,"TE-052",0]] },
  { seed: 7, outcome: "Defeat", reason: "Shadow claimed 2 locations.", scores: [[11, 4], [0, 3], [0, 2]],
    plays: [[2,"TE-039",1],[3,"TE-032",1],[4,"TE-042",0],[5,"TE-054",0],[5,"TE-017",2],[6,"TE-031",0],[6,"TE-052",1],[6,"TE-048",0]] },
  { seed: 11, outcome: "Victory", reason: "Guardian won the location-points tiebreaker, 6 to 3.", scores: [[1, 1], [5, 0], [0, 2]],
    plays: [[1,"TE-048",0],[2,"TE-031",2],[3,"TE-054",0],[3,"TE-027",2],[4,"TE-040",1],[5,"TE-039",1],[5,"TE-032",2],[6,"TE-042",1]] },
] as const;

for (const { seed, outcome, reason, plays, scores } of finalCases) {
  test(`shows the V3.1 ${outcome} with authoritative final HP at seed ${seed}`, async ({ page }) => {
    await page.goto(`/?seed=${seed}`);
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByLabel("Combat playback").selectOption("instant");
    await page.getByRole("button", { name: "Main Menu", exact: true }).click();
    await page.getByTestId("play").click();
    await page.getByTestId("choose-deck").click();
    await page.getByTestId("start-match").click();
    for (let turn = 1; turn <= 6; turn++) {
      await expect(page.getByTestId("turn-indicator")).toHaveText(`${turn} / 6`);
      for (const [, id, lane] of plays.filter(([at]) => at === turn)) {
        const card = page.locator(`[data-testid^="hand-card-"][data-definition-id="${id}"]`);
        expect(await inspectForDeployment(page, card)).toBe(true);
        await page.getByTestId(`deploy-lane-${lane}`).click();
      }
      await page.getByTestId("lock-turn").click();
    }
    await expect(page.getByTestId("results-headline")).toHaveText(outcome);
    await expect(page.getByTestId("results-reason")).toHaveText(reason);
    await expect(page.getByTestId("result-artwork")).toHaveAttribute("src", new RegExp(outcome.toLowerCase()));
    for (const [lane, [guardian, shadow]] of scores.entries()) {
      await expect(page.getByTestId(`result-lane-${lane}-g-score`)).toHaveText(String(guardian));
      await expect(page.getByTestId(`result-lane-${lane}-s-score`)).toHaveText(String(shadow));
    }
    await page.getByTestId("results-home").click();
    await expect(page.getByTestId("play")).toBeVisible();
  });
}

test.describe("Shadow touch practice", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("shows the Shadow collection, inspects a hand card and finishes V3 practice", async ({ page }) => {
    await page.goto("/?seed=2");
    await page.getByRole("button", { name: "Settings", exact: true }).tap();
    await page.getByLabel("Combat playback").selectOption("instant");
    await page.getByRole("button", { name: "Main Menu", exact: true }).tap();
    await page.getByTestId("play").tap();
    await page.getByTestId("faction-SHADOW").check();
    await page.getByTestId("choose-deck").tap();
    await page.getByRole("button", { name: "Manage decks" }).tap();
    await expect(page.locator('[data-testid^="pool-card-"]')).toHaveCount(35);
    await expect(page.getByTestId("pool-card-TE-001")).toHaveCount(0);
    await page.getByTestId("details-TE-002").tap();
    await expect(page.getByTestId("card-detail-modal")).toContainText("Reign of Shadows");
    await page.getByRole("button", { name: "Close card details" }).tap();
    await page.getByTestId("details-TE-017").tap();
    await expect(page.getByTestId("card-detail-modal")).toContainText("Echo of the Fallen");
    await page.getByRole("button", { name: "Close card details" }).tap();
    await page.getByRole("button", { name: "Manage Deck", exact: true }).tap();
    await expect(page.getByTestId("deck-card-TE-002")).toBeAttached();
    await page.getByRole("button", { name: "Close Deck" }).tap();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await page.getByRole("button", { name: "Back to match setup" }).tap();
    await page.getByTestId("start-match").tap();
    await expect(page.getByTestId("battlefield")).toHaveAttribute("data-side", "SHADOW");
    const card = page.locator('[data-testid^="hand-card-"][data-definition-id="TE-027"]');
    const touch = await page.context().newCDPSession(page);
    await holdForDetails(page, card, touch);
    await touch.detach();
    await expect(page.getByTestId("card-detail-modal")).toContainText("Forbidden Lesson");
    await page.getByRole("button", { name: "Close card details" }).tap();
    expect(await inspectForDeployment(page, card, true)).toBe(true);
    await page.getByTestId("deploy-lane-1").tap();
    await expect(page.getByTestId("queue-summary")).toContainText("1 card");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    for (let turn = 1; turn <= 6; turn++) {
      await expect(page.getByTestId("turn-indicator")).toHaveText(`${turn} / 6`);
      await page.getByTestId("lock-turn").tap();
    }
    await expect(page.getByTestId("results-headline")).toHaveText(/Victory|Defeat|Draw/);
  });
});
