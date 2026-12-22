import { test, expect, type Page, type Locator } from "@playwright/test";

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

async function waitForPlanOrResults(page: Page, timeout = 25_000): Promise<void> {
  await page.waitForFunction(
    () => {
      if (document.querySelector('[data-testid="results-panel"]')) return true;
      const lock = document.querySelector<HTMLButtonElement>('[data-testid="lock-turn"]');
      const phase = document.querySelector('[data-testid="phase-indicator"]')?.textContent ?? "";
      return lock !== null && !lock.disabled && phase.includes("Plan");
    },
    null,
    { timeout },
  );
}

/** Number of lane columns still showing the "Hidden" location badge. */
async function hiddenLaneCount(page: Page): Promise<number> {
  return page
    .locator('section[data-testid^="lane-"]')
    .getByText("Hidden", { exact: true })
    .count();
}

async function horizontalOverflow(page: Page): Promise<{ scrollWidth: number; innerWidth: number }> {
  return page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
}

/** Desktop/pointer flow: select hand cards and deploy affordable ones, cycling lanes. */
async function queueAffordableCardsDesktop(page: Page): Promise<number> {
  const cards = page.locator('[data-testid^="hand-card-"]:not([disabled])');
  const count = await cards.count();
  let queued = 0;
  for (let i = 0; i < count; i++) {
    const card = cards.nth(i);
    await card.click();
    const lane = queued % 3;
    const laneButton = page.getByTestId(`deploy-lane-${lane}`);
    if (!(await laneButton.isEnabled())) {
      await card.click();
      continue;
    }
    await laneButton.click();
    const error = page.getByTestId("battle-error");
    if (await error.isVisible().catch(() => false)) {
      await card.click(); // deselect the rejected card
    } else {
      queued++;
    }
  }
  return queued;
}

interface FocusInfo {
  testId: string;
  defId: string;
  disabled: boolean;
  tag: string;
}

async function tabUntil(page: Page, predicate: (info: FocusInfo) => boolean, maxTabs = 140): Promise<boolean> {
  for (let i = 0; i < maxTabs; i++) {
    await page.keyboard.press("Tab");
    const info = await page.evaluate<FocusInfo>(() => {
      const el = document.activeElement as HTMLElement | null;
      return {
        testId: el?.getAttribute("data-testid") ?? "",
        defId: el?.getAttribute("data-definition-id") ?? "",
        disabled: el instanceof HTMLButtonElement ? el.disabled : false,
        tag: el?.tagName ?? "",
      };
    });
    if (predicate(info)) return true;
  }
  return false;
}

/* ------------------------------------------------------------------ */
/* Desktop: full match flow                                            */
/* ------------------------------------------------------------------ */

test.describe("practice match vs Normal bot (desktop)", () => {
  test("home → deck builder → edit deck → full six-turn match → result → rematch → concede", async ({
    page,
  }) => {
    const errors = collectErrors(page);
    await page.goto("/?seed=424242");

    // Home screen.
    await expect(page.getByRole("heading", { name: "Tin Elaka", level: 1 })).toBeVisible();
    await expect(page.getByTestId("faction-GUARDIAN")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("timer-toggle")).not.toBeChecked();

    // Deck builder: 12-card deck, all 36 Echoes available.
    await page.getByTestId("open-deck-builder").click();
    await expect(page.getByTestId("deck-count")).toContainText("12/12");
    await expect(page.getByTestId("deck-count")).toContainText("Ready");
    await expect(page.locator('[data-testid^="pool-card-"]')).toHaveCount(36);

    // Remove one card → incomplete, cannot start; add a distinct card → valid again.
    await page.getByTestId("deck-remove-TE-027").click();
    await expect(page.getByTestId("deck-count")).toContainText("11/12");
    await expect(page.getByTestId("deck-count")).toContainText("Incomplete");
    await expect(page.getByTestId("deck-start-match")).toBeDisabled();
    await page.getByTestId("add-TE-002").click();
    await expect(page.getByTestId("deck-count")).toContainText("12/12");
    await expect(page.getByTestId("deck-count")).toContainText("Ready");
    await expect(page.getByTestId("deck-card-TE-002")).toBeVisible();
    await expect(page.getByTestId("deck-card-TE-027")).toHaveCount(0);

    // Inspector shows printed stats and ability text for a pool card.
    await page.getByTestId("details-TE-001").click();
    const sidebar = page.locator('aside[aria-label="Card inspector"]');
    await expect(sidebar).toContainText("Bonbibi");
    await expect(sidebar).toContainText("Forest's Blessing");
    await expect(sidebar).toContainText("Heals each other ally here by 2 HP");

    // Deck persists across a full page reload (only the valid 12-card deck is stored).
    await page.reload();
    await page.getByTestId("open-deck-builder").click();
    await expect(page.getByTestId("deck-card-TE-002")).toBeVisible();
    await expect(page.getByTestId("deck-card-TE-027")).toHaveCount(0);
    const stored = await page.evaluate(() => ({
      keys: Object.keys(window.localStorage).sort(),
      decks: JSON.parse(window.localStorage.getItem("tin-elaka.decks.v1") ?? "null") as Record<
        string,
        string[]
      >,
    }));
    expect(stored.keys).toEqual(["tin-elaka.decks.v1"]);
    expect(stored.decks.GUARDIAN).toHaveLength(12);
    expect(stored.decks.GUARDIAN).toContain("TE-002");
    expect(stored.decks.GUARDIAN).not.toContain("TE-027");

    // Start the match with the edited deck.
    await page.getByTestId("deck-start-match").click();
    await expect(page.getByTestId("turn-indicator")).toHaveText("1 / 6");
    await expect(page.getByTestId("phase-indicator")).toHaveText("Plan Phase");
    await expect(page.getByTestId("energy-indicator")).toContainText("1 / 1");
    await expect(page.locator('section[data-testid^="lane-"]')).toHaveCount(3);
    await expect(page.locator('[data-testid^="hand-card-"]')).toHaveCount(4);
    await expect(page.getByTestId("opponent-status")).toContainText("Plan: waiting");
    // Opponent status shows only public counts, never hand identities.
    await expect(page.getByTestId("opponent-status")).not.toContainText("TE-");

    let totalQueued = 0;
    for (let turn = 1; turn <= 6; turn++) {
      await waitForPlanOrResults(page);
      await expect(page.getByTestId("turn-indicator")).toHaveText(`${turn} / 6`);
      await expect(page.getByTestId("phase-indicator")).toHaveText("Plan Phase");

      // Progressive reveal: one fewer hidden location after each of turns 1–3.
      const expectedHidden = Math.max(0, 3 - turn);
      expect(await hiddenLaneCount(page)).toBe(expectedHidden);
      if (expectedHidden > 0) {
        await expect(page.locator('section[data-testid^="lane-"]').getByText("Concealed location").first()).toBeVisible();
      } else {
        await expect(page.locator('section[data-testid^="lane-"]').getByText("Concealed location")).toHaveCount(0);
      }

      // Energy shown before planning equals the turn number.
      await expect(page.getByTestId("energy-indicator")).toContainText(`${turn} / ${turn}`);

      totalQueued += await queueAffordableCardsDesktop(page);
      await page.getByTestId("lock-turn").click();
      await page.waitForTimeout(140);
    }

    // Results screen.
    await expect(page.getByTestId("results-panel")).toBeVisible({ timeout: 25_000 });
    await expect(page.getByTestId("results-headline")).toContainText(/Victory|Defeat|Draw/);
    await expect(page.getByTestId("results-reason")).not.toBeEmpty();
    await expect(page.locator('article[data-testid^="result-lane-"]')).toHaveCount(3);
    await expect(page.getByTestId("results-panel")).toContainText("Seed 424242");
    expect(totalQueued).toBeGreaterThan(0);

    // Effect log is populated and never exposes private plan-change events.
    const log = page.getByTestId("event-log");
    expect(await log.locator("li").count()).toBeGreaterThan(20);
    await expect(log.locator('[data-event-type="PLAN_CHANGED"]')).toHaveCount(0);
    await expect(log).toContainText("Turn 6 ended");

    // Rematch resets the board and uses the next deterministic seed.
    await page.getByTestId("rematch").click();
    await expect(page.getByTestId("turn-indicator")).toHaveText("1 / 6");
    await expect(page.getByTestId("phase-indicator")).toHaveText("Plan Phase");
    await expect(page.locator('[data-testid^="unit-"]')).toHaveCount(0);
    await expect(page.locator('[data-testid^="hand-card-"]')).toHaveCount(4);
    await expect(page.getByTestId("battle-prompt")).toContainText("Select a card from your hand");

    // Concede dialog: cancel keeps the match alive, confirm awards the win to the opponent.
    await page.getByTestId("concede").click();
    await expect(page.getByTestId("concede-dialog")).toBeVisible();
    await page.getByTestId("cancel-concede").click();
    await expect(page.getByTestId("concede-dialog")).toHaveCount(0);
    await expect(page.getByTestId("turn-indicator")).toHaveText("1 / 6");

    await page.getByTestId("concede").click();
    await page.getByTestId("confirm-concede").click();
    await expect(page.getByTestId("results-panel")).toBeVisible();
    await expect(page.getByTestId("results-headline")).toHaveText("Defeat — Shadow wins");
    await expect(page.getByTestId("results-reason")).toContainText("You conceded the match");
    await expect(page.getByTestId("results-panel")).toContainText("Seed 424243");

    // From results we can edit the deck again.
    await page.getByTestId("results-edit-deck").click();
    await expect(page.getByRole("heading", { name: "Deck Builder" })).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("how to play screen explains the rules and links into practice", async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto("/?seed=11");
    await page.getByRole("navigation", { name: "Primary" }).getByRole("button", { name: "How to Play" }).click();
    await expect(page.getByRole("heading", { name: "How to Play", level: 1 })).toBeVisible();
    await expect(page.getByRole("heading", { name: "The goal" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Each turn" })).toBeVisible();
    await expect(page.getByText("25-second planning timer").first()).toBeVisible();
    await page.getByRole("button", { name: "Enter Practice Battlefield" }).click();
    await expect(page.getByTestId("turn-indicator")).toHaveText("1 / 6");
    expect(errors).toEqual([]);
  });
});

/* ------------------------------------------------------------------ */
/* Desktop: optional timer and animated resolution playback            */
/* ------------------------------------------------------------------ */

test.describe("optional planning timer and resolution playback", () => {
  test.use({ reducedMotion: "no-preference" });

  test("timer is persisted, runs only while planning, and resolution can be skipped", async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto("/?seed=4242");

    // Enable the optional timer; it persists across reloads.
    await page.getByTestId("timer-toggle").check();
    await expect(page.getByTestId("timer-toggle")).toBeChecked();
    await page.reload();
    await expect(page.getByTestId("timer-toggle")).toBeChecked();
    const prefs = await page.evaluate(() => JSON.parse(window.localStorage.getItem("tin-elaka.prefs.v1") ?? "null"));
    expect(prefs).toMatchObject({ version: 1, faction: "GUARDIAN", timerEnabled: true });

    await page.getByTestId("start-match").click();
    await expect(page.getByTestId("turn-indicator")).toHaveText("1 / 6");
    const timer = page.getByTestId("timer");
    await expect(timer).toBeVisible();
    await expect(timer).toContainText(/\d+s/);

    // Turn 1: pass. Resolution begins with the Resolving phase, the skip button, and no planning timer.
    await page.getByTestId("lock-turn").click();
    await expect(page.getByTestId("phase-indicator")).toHaveText("Resolving");
    await expect(page.getByTestId("skip-resolution")).toBeVisible();
    await expect(page.getByTestId("battle-prompt")).toContainText("Resolving plays");
    await expect(timer).toHaveCount(0);
    // The human is locked; their committed state is visible while resolving.
    await expect(page.getByTestId("lock-turn")).toHaveCount(0);

    await page.getByTestId("skip-resolution").click();
    await expect(page.getByTestId("turn-indicator")).toHaveText("2 / 6");
    await expect(page.getByTestId("phase-indicator")).toHaveText("Plan Phase");
    await expect(timer).toBeVisible();

    // Turn 2: queue the 1-cost Ayman Shikkha, lock, watch the first resolution step, then skip.
    const cheap = page.locator('[data-testid^="hand-card-"][data-definition-id="TE-027"]');
    await expect(cheap).toHaveCount(1);
    await cheap.click();
    await page.getByTestId("deploy-lane-1").click();
    await expect(page.getByTestId("queue-summary")).toContainText("1 card · 1 Energy");
    await page.getByTestId("lock-turn").click();

    await expect(page.getByTestId("phase-indicator")).toHaveText("Resolving");
    await expect(timer).toHaveCount(0);
    // Skip all remaining resolution steps for this turn.
    await page.getByTestId("skip-resolution").click();
    await expect(page.getByTestId("turn-indicator")).toHaveText("3 / 6");
    await expect(page.getByTestId("phase-indicator")).toHaveText("Plan Phase");
    await expect(timer).toBeVisible();
    // Ayman Shikkha resolved into lane 2 (player zone) and remains on the board.
    await expect(
      page.locator(
        'section[data-testid="lane-1"] .bf-zone--player [data-testid^="unit-"][data-definition-id="TE-027"]',
      ),
    ).toBeVisible();

    // While the planning phase is active, queue actions are possible again.
    await expect(page.getByTestId("lock-turn")).toBeVisible();
    expect(errors).toEqual([]);
  });
});

/* ------------------------------------------------------------------ */
/* Keyboard-only flow                                                  */
/* ------------------------------------------------------------------ */

test.describe("keyboard controls", () => {
  test("starts a match, selects and deploys a card, locks the turn and resolves using only the keyboard", async ({
    page,
  }) => {
    const errors = collectErrors(page);
    await page.goto("/?seed=4242");

    // Tab to Start Practice Match and press Enter.
    expect(
      await tabUntil(page, (info) => info.testId === "start-match" && !info.disabled),
    ).toBe(true);
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("turn-indicator")).toHaveText("1 / 6");

    // Tab to Lock Turn and press Enter to pass turn 1.
    expect(await tabUntil(page, (info) => info.testId === "lock-turn" && !info.disabled)).toBe(true);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(140);
    await waitForPlanOrResults(page);
    await expect(page.getByTestId("turn-indicator")).toHaveText("2 / 6");
    await expect(page.getByTestId("phase-indicator")).toHaveText("Plan Phase");

    // Tab to Ayman Shikkha (1 Energy), activate it, then tab around to an enabled lane destination.
    expect(
      await tabUntil(page, (info) => info.testId.startsWith("hand-card-") && info.defId === "TE-027"),
    ).toBe(true);
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("battle-prompt")).toContainText("Selected");
    expect(
      await tabUntil(page, (info) => info.testId.startsWith("deploy-lane-") && !info.disabled),
    ).toBe(true);
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("queue-summary")).toContainText("1 card · 1 Energy");

    // Tab to Lock Turn and resolve turn 2.
    expect(await tabUntil(page, (info) => info.testId === "lock-turn" && !info.disabled)).toBe(true);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(140);
    await waitForPlanOrResults(page);
    await expect(page.getByTestId("turn-indicator")).toHaveText("3 / 6");
    // Ayman Shikkha resolved into the first legal lane (lane 1, player zone).
    await expect(
      page.locator(
        'section[data-testid="lane-0"] .bf-zone--player [data-testid^="unit-"][data-definition-id="TE-027"]',
      ),
    ).toBeVisible();

    // Escape closes the concede dialog (keyboard-accessible cancellation).
    await page.getByTestId("concede").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("concede-dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("concede-dialog")).toHaveCount(0);
    await expect(page.getByTestId("turn-indicator")).toHaveText("3 / 6");

    expect(errors).toEqual([]);
  });
});

/* ------------------------------------------------------------------ */
/* Mobile viewport                                                     */
/* ------------------------------------------------------------------ */

test.describe("mobile viewport (390 × 844, touch)", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  test("no horizontal overflow; tap to select, inspect in modal, deploy, lock and finish a match", async ({
    page,
  }) => {
    const errors = collectErrors(page);
    // Seed 2: Guardian opens with the 1-cost Ayman Shikkha and draws Polash Rong on turn 2.
    await page.goto("/?seed=2");

    // Home.
    let size = await horizontalOverflow(page);
    expect(size.scrollWidth).toBeLessThanOrEqual(size.innerWidth);

    // Deck builder overflow check + modal inspector.
    await page.getByTestId("open-deck-builder").tap();
    await expect(page.getByTestId("deck-count")).toContainText("12/12");
    size = await horizontalOverflow(page);
    expect(size.scrollWidth).toBeLessThanOrEqual(size.innerWidth);
    await page.getByTestId("details-TE-001").tap();
    const modal = page.getByTestId("inspector-modal");
    await expect(modal).toBeVisible();
    await expect(modal).toContainText("Bonbibi");
    await modal.getByRole("button", { name: "Close dialog" }).tap();
    await expect(modal).toHaveCount(0);

    // Start the match from the deck builder.
    await page.getByTestId("deck-start-match").tap();
    await expect(page.getByTestId("turn-indicator")).toHaveText("1 / 6");
    size = await horizontalOverflow(page);
    expect(size.scrollWidth).toBeLessThanOrEqual(size.innerWidth);

    // Location details open in the mobile modal.
    await page.locator('[data-testid^="lane-"] button[aria-label^="Location details"]').first().tap();
    await expect(modal).toBeVisible();
    await expect(modal).toContainText("Revealed on turn 1");
    await modal.getByRole("button", { name: "Close dialog" }).tap();

    let totalQueued = 0;
    for (let turn = 1; turn <= 6; turn++) {
      await waitForPlanOrResults(page);
      await expect(page.getByTestId("turn-indicator")).toHaveText(`${turn} / 6`);

      // Tap hand cards to select them (selection itself never opens the inspector modal;
      // if a modal is open for any reason it must be closed before choosing a lane).
      const cards = page.locator('[data-testid^="hand-card-"]:not([disabled])');
      const count = await cards.count();
      let queuedThisTurn = 0;
      for (let i = 0; i < count; i++) {
        const card = cards.nth(i);
        await card.tap();
        if (await modal.isVisible().catch(() => false)) {
          await modal.getByRole("button", { name: "Close dialog" }).tap();
          await expect(modal).toHaveCount(0);
        }
        const lane = queuedThisTurn % 3;
        const laneButton = page.getByTestId(`deploy-lane-${lane}`);
        if (!(await laneButton.isEnabled())) {
          await card.tap(); // deselect
          continue;
        }
        await laneButton.tap();
        const error = page.getByTestId("battle-error");
        if (await error.isVisible().catch(() => false)) {
          await card.tap(); // undo rejected selection
        } else {
          queuedThisTurn++;
        }
      }
      totalQueued += queuedThisTurn;
      if (turn === 1) {
        // Ayman Shikkha was queued in lane 1 for 1 Energy.
        await expect(page.getByTestId("queue-summary")).toContainText("1 card · 1 Energy");
      }
      await page.getByTestId("lock-turn").tap();
      await page.waitForTimeout(140);
    }

    await expect(page.getByTestId("results-panel")).toBeVisible({ timeout: 25_000 });
    await expect(page.locator('article[data-testid^="result-lane-"]')).toHaveCount(3);
    expect(totalQueued).toBeGreaterThan(0);
    size = await horizontalOverflow(page);
    expect(size.scrollWidth).toBeLessThanOrEqual(size.innerWidth);

    // Rematch works from the results screen on mobile.
    await page.getByTestId("rematch").tap();
    await expect(page.getByTestId("turn-indicator")).toHaveText("1 / 6");
    await expect(page.getByTestId("phase-indicator")).toHaveText("Plan Phase");
    size = await horizontalOverflow(page);
    expect(size.scrollWidth).toBeLessThanOrEqual(size.innerWidth);

    expect(errors).toEqual([]);
  });
});

/* ------------------------------------------------------------------ */
/* Persistence fallbacks and refresh safety                            */
/* ------------------------------------------------------------------ */

test.describe("browser-local persistence and refresh safety", () => {
  test("corrupt storage falls back to defaults; refresh mid-match restarts cleanly; only prefs and decks are stored", async ({
    page,
  }) => {
    const errors = collectErrors(page);
    await page.goto("/?seed=777");

    // Corrupt both versioned keys, then reload.
    await page.evaluate(() => {
      window.localStorage.setItem("tin-elaka.prefs.v1", "{not valid json");
      window.localStorage.setItem(
        "tin-elaka.decks.v1",
        JSON.stringify({ GUARDIAN: ["TE-001"], SHADOW: "garbage" }),
      );
    });
    await page.reload();

    // Defaults are restored safely: Guardian faction, valid starter deck, timer off.
    await expect(page.getByTestId("faction-GUARDIAN")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("timer-toggle")).not.toBeChecked();
    await expect(page.getByText("12 distinct Echoes — ready for battle.")).toBeVisible();

    // Saving preferences writes sanitized, versioned data back.
    await page.getByTestId("timer-toggle").check();
    const prefs = await page.evaluate(() => JSON.parse(window.localStorage.getItem("tin-elaka.prefs.v1") ?? "null"));
    expect(prefs).toEqual({ version: 1, faction: "GUARDIAN", timerEnabled: true, mirrorDeck: false });
    // The corrupted stored deck is ignored (starter deck in memory) and not trusted.
    await page.getByTestId("open-deck-builder").click();
    await expect(page.getByTestId("deck-count")).toContainText("12/12");
    await expect(page.getByTestId("deck-count")).toContainText("Ready");

    // Start a match; no match state is persisted.
    await page.getByTestId("deck-start-match").click();
    await expect(page.getByTestId("turn-indicator")).toHaveText("1 / 6");
    const keys = await page.evaluate(() => Object.keys(window.localStorage).sort());
    expect(keys).toEqual(["tin-elaka.decks.v1", "tin-elaka.prefs.v1"]);
    const storedValues = await page.evaluate(() =>
      Object.keys(window.localStorage).map((k) => window.localStorage.getItem(k) ?? ""),
    );
    for (const value of storedValues) {
      expect(value).not.toContain("GUARDIAN\":{\"deck");
      expect(value.length).toBeLessThan(2000);
    }

    // Refresh mid-match: must not crash; the app returns to Home and the match is restarted fresh.
    await page.reload();
    await expect(page.getByRole("heading", { name: "Tin Elaka", level: 1 })).toBeVisible();
    await expect(page.getByTestId("start-match")).toBeVisible();
    await expect(page.getByTestId("timer-toggle")).toBeChecked();
    await page.getByTestId("start-match").click();
    await expect(page.getByTestId("turn-indicator")).toHaveText("1 / 6");
    await expect(page.getByTestId("phase-indicator")).toHaveText("Plan Phase");
    await expect(page.locator('[data-testid^="unit-"]')).toHaveCount(0);

    expect(errors).toEqual([]);
  });
});
