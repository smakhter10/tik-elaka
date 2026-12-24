import { expect, test, type Locator, type Page } from "@playwright/test";
import { inspectForDeployment } from "./inspectHand";
import { LOCATION_SUMMARIES } from "../../src/components/battlefield/locationCopy";

async function duel(page: Page) {
  await page.goto("/?rules=v2&seed=2");
  await page.getByTestId("play").click();
  await page.getByTestId("choose-deck").click();
  await page.getByTestId("start-match").click();
  await expect(page.getByTestId("turn-indicator")).toHaveText("1 / 6");
}

const ayman = (page: Page) => page.locator('[data-testid^="hand-card-"][data-definition-id="TE-027"]');
async function center(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("Missing drag target");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test("mouse lift cancels without queuing, then queues at a concealed lane and removes explicitly", async ({ page }) => {
  await duel(page);
  await ayman(page).click();
  await expect(page.getByRole("dialog")).toContainText(/Ayman Shikkha/i);
  await page.getByRole("button", { name: "Close card details" }).click();
  const start = await center(ayman(page));
  const lane = await center(page.getByTestId("location-0"));
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(lane.x, lane.y, { steps: 12 });
  await expect(page.locator(".bf-card-drag")).toContainText("1 Energy · 0 left");
  await expect(page.getByTestId("lane-0")).toHaveAttribute("data-drop-legal", "true");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(page.locator(".bf-card-drag")).toHaveCount(0);
  await expect(page.getByTestId("queue-summary")).toContainText("0 cards");

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(20, 20, { steps: 10 });
  await page.mouse.up();
  await expect(page.getByTestId("battle-prompt")).toContainText("Drop on a location");
  await expect(page.getByTestId("queue-summary")).toContainText("0 cards");

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(lane.x, lane.y, { steps: 12 });
  await page.mouse.up();
  await expect(page.getByTestId("card-detail-modal")).toHaveCount(0);
  await expect(page.getByTestId("location-0")).toHaveAttribute("data-revealed", "false");
  await expect(page.getByTestId("location-0").getByTestId("location-ability-summary")).toHaveCount(0);
  await expect(page.getByTestId("queue-summary")).toContainText("1 card");
  await expect(ayman(page)).toHaveCount(0);
  const queued = page.getByRole("button", { name: /Return to hand\. Ayman Shikkha/i });
  await queued.click();
  await expect(ayman(page)).toBeVisible();
  await inspectForDeployment(page, ayman(page));
  await page.getByTestId("deploy-lane-0").click();
  await queued.focus();
  await queued.press("Enter");
  await expect(page.getByTestId("queue-summary")).toContainText("0 cards");
  await expect(queued).toHaveCount(0);
  await expect(ayman(page)).toBeFocused();
});

test.describe("touch deployment", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("taps inspect, a vertical drag queues, and horizontal scrolling stays safe", async ({ page }) => {
    await duel(page);
    const touch = await page.context().newCDPSession(page);
    await ayman(page).tap();
    await expect(page.getByTestId("card-detail-modal")).toBeVisible();
    await page.getByRole("button", { name: "Close card details" }).tap();
    await expect(page.getByTestId("card-detail-modal")).toHaveCount(0);
    const start = await center(ayman(page));
    const lane = await center(page.getByTestId("location-0"));
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [start] });
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchMove", touchPoints: [{ x: start.x, y: start.y - 22 }],
    });
    await expect(page.locator(".bf-card-drag")).toHaveCount(1);
    await touch.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
    await expect(page.locator(".bf-card-drag")).toHaveCount(0);
    await expect(page.getByTestId("queue-summary")).toContainText("0 cards");
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [start] });
    for (let step = 1; step <= 10; step++) {
      // Lift predominantly vertically before moving across the board.
      const x = step < 3 ? start.x : start.x + (lane.x - start.x) * ((step - 2) / 8);
      const y = start.y + (lane.y - start.y) * step / 10;
      await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y }] });
    }
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(page.getByTestId("queue-summary")).toContainText("1 card");
    await expect(page.getByTestId("card-detail-modal")).toHaveCount(0);
    await expect(ayman(page)).toHaveCount(0);
    await page.getByRole("button", { name: /Return to hand\. Ayman Shikkha/i }).tap();
    await expect(ayman(page)).toBeVisible();
    await expect(page.getByTestId("queue-summary")).toContainText("0 cards");
    await page.getByTestId("lock-turn").tap();
    await expect(page.getByTestId("turn-indicator")).toHaveText("2 / 6");

    const hand = page.getByTestId("hand");
    const box = (await hand.boundingBox())!;
    const point = { x: box.x + box.width - 35, y: box.y + box.height / 2 };
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    for (let index = 1; index <= 6; index++) {
      await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: point.x - index * 24, y: point.y }] });
    }
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(() => hand.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    await expect(page.getByTestId("queue-summary")).toContainText("0 cards");
    await expect(page.getByTestId("card-detail-modal")).toHaveCount(0);
  });
});

test.describe("cinematic playback", () => {
  test.use({ reducedMotion: "no-preference" });
  test("shows actual ability feedback and Skip clears the spotlight", async ({ page }) => {
    await duel(page);
    await inspectForDeployment(page, ayman(page));
    await page.getByTestId("deploy-lane-0").click();
    await page.getByTestId("lock-turn").click();
    const spotlight = page.getByTestId("ability-spotlight");
    await expect(spotlight).toContainText("Quick Lesson");
    await expect(spotlight).toContainText("1 card drawn");
    await expect(page.getByTestId("skip-resolution")).toBeInViewport();
    await page.getByTestId("skip-resolution").click();
    await expect(spotlight).toHaveCount(0);
    await expect(page.getByTestId("turn-indicator")).toHaveText("2 / 6");
    await page.getByTestId("battle-settings").click();
    await page.getByLabel("Cinematic Ability Reveals").uncheck();
    await page.getByRole("button", { name: "Close settings" }).click();
    await page.reload();
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await expect(page.getByLabel("Cinematic Ability Reveals")).not.toBeChecked();
  });
});

test("keeps the title controls and all 18 location summaries readable at representative widths", async ({ page }) => {
  const sizes = [[1920, 1080], [1440, 900], [1366, 768], [390, 844], [360, 640], [320, 568], [844, 390]];
  await page.goto("/?rules=v2");
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await expect(page.getByTestId("play")).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("button", { name: "Settings", exact: true })).toBeInViewport({ ratio: 1 });
    const play = (await page.getByTestId("play").boundingBox())!;
    const menu = (await page.getByRole("navigation", { name: "Main menu" }).boundingBox())!;
    expect(menu.y - (play.y + play.height)).toBeGreaterThan(0);
    expect(menu.y - (play.y + play.height)).toBeLessThan(32);
  }
  await page.goto("/battlefield-preview.html?scenario=full-24");
  const visible = page.getByTestId("location-ability-summary").first();
  await expect(visible).toBeAttached();
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const clipped = await visible.evaluate((element, summaries) => {
      const rule = element.querySelector("span")!;
      let timing = element.querySelector("strong");
      if (!timing) { timing = document.createElement("strong"); element.prepend(timing); }
      timing.textContent = "G ready · S spent";
      const card = element.closest(".te-loc-card")!.getBoundingClientRect();
      const title = element.closest(".te-loc-card")!.querySelector(".te-loc-card__nameplate")!.getBoundingClientRect();
      return Object.entries(summaries).filter(([, summary]) => {
        rule.textContent = summary;
        const bounds = element.getBoundingClientRect();
        return bounds.bottom > card.bottom || bounds.top < title.bottom || rule.scrollWidth > rule.clientWidth + 1;
      }).map(([id]) => id);
    }, LOCATION_SUMMARIES);
    expect(clipped, `location summaries at ${width}×${height}`).toEqual([]);
  }
});
