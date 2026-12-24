import type { Locator, Page } from "@playwright/test";

/** Accessible alternative to dragging. Unaffordable cards remain inspectable. */
export async function inspectForDeployment(page: Page, card: Locator, touch = false): Promise<boolean> {
  await page.locator('[data-testid="battlefield"][data-phase="PLAN"]').waitFor();
  await page.locator('[data-testid="battlefield"][data-phase="PLAN"]').waitFor();
  if (touch) await card.tap();
  else await card.click();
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
