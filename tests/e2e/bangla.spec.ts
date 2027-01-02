import { expect, test } from "@playwright/test";

test.describe("Bangla on a narrow phone", () => {
  test.use({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });

  test("switches language, finds a Bangla card, reads the guide and starts a match", async ({ page }) => {
    await page.goto("/?seed=2");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await page.getByRole("button", { name: "বাংলা", exact: true }).tap();
    await expect(page.locator("html")).toHaveAttribute("lang", "bn");
    await page.reload();
    await expect(page.getByRole("button", { name: "English", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "খেলার নিয়ম", exact: true }).tap();
    await expect(page.getByRole("heading", { name: "খেলার নিয়ম", exact: true })).toBeVisible();
    await expect(page.getByText(/পূর্ণ ঢাল ও সুরক্ষা ভাঙা পর্যন্ত/)).toBeVisible();
    await page.getByRole("button", { name: "প্রধান মেনু", exact: true }).tap();

    await page.getByTestId("open-deck-builder").tap();
    const search = page.getByPlaceholder("ইকো খুঁজুন");
    await search.fill("বনবিবি");
    await page.getByTestId("details-TE-001").tap();
    const details = page.getByTestId("card-detail-modal");
    await expect(details.getByRole("heading", { name: "বনের আশ্রয়", exact: true })).toBeVisible();
    await expect(details.getByText(/নিজেসহ এখানকার সব জীবিত মিত্রের/)).toBeVisible();
    await details.getByRole("button", { name: "কার্ডের বিস্তারিত বন্ধ করুন" }).tap();
    await page.getByRole("button", { name: "প্রধান মেনু", exact: true }).tap();

    await page.getByTestId("play").tap();
    await page.getByTestId("choose-deck").tap();
    await page.getByTestId("start-match").tap();
    await expect(page.getByTestId("phase-indicator")).toHaveText("পরিকল্পনা");
    await expect(page.getByTestId("lock-turn")).toHaveText("টার্ন পাস");
    await expect(page.getByTestId("lock-turn")).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  });
});

test("switches back to English from settings", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "বাংলা", exact: true }).click();
  await page.getByRole("button", { name: "সেটিংস", exact: true }).click();
  await page.getByRole("combobox", { name: "ভাষা" }).selectOption("en");
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});
