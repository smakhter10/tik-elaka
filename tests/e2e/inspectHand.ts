import type { CDPSession, Locator, Page } from "@playwright/test";

export async function holdForDetails(page: Page, card: Locator, touch: CDPSession, modalId = "card-detail-modal") {
  await card.scrollIntoViewIfNeeded();
  const box = (await card.boundingBox())!;
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [
    { x: box.x + box.width / 2, y: box.y + box.height / 2 },
  ] });
  try {
    await page.getByTestId(modalId).waitFor();
  } finally {
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }
}

/** Accessible alternative to dragging. Unaffordable cards remain inspectable. */
export async function inspectForDeployment(page: Page, card: Locator, touch = false): Promise<boolean> {
  await page.locator('[data-testid="battlefield"][data-phase="PLAN"]').waitFor();
  if (touch) {
    const session = await page.context().newCDPSession(page);
    try { await holdForDetails(page, card, session); }
    finally { await session.detach(); }
  } else await card.click();
  const detail = page.getByTestId("card-detail-modal");
  await detail.waitFor();
  const deploy = detail.getByRole("button", { name: "Deploy", exact: true });
  const allowed = await deploy.count() > 0 && await deploy.isEnabled();
  const action = allowed ? deploy : detail.getByRole("button", { name: "Close card details" });
  if (touch) await action.tap();
  else await action.click();
  await detail.waitFor({ state: "hidden" });
  return allowed;
}
