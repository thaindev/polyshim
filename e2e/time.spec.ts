import { expect, test } from "@playwright/test";

// WebKit on macOS lists some zones by their old name (Asia/Saigon): the current one must find them too.
test("finds a time zone by its current name, and shows that name", async ({ page }) => {
  await page.addInitScript({ path: "e2e/tauri-mock.js" });
  await page.goto("/");
  await page.getByRole("button", { name: "Time Converter", exact: true }).click();
  const tool = page.locator("[data-tool=time]");
  await tool.getByLabel("Timestamp or date").fill("1796096180");
  // Asia/Calcutta to WebKit. (Ho Chi Minh would be the local zone on this machine, shown once.)
  await tool.getByLabel("Extra time zone").fill("Asia/Kolkata");
  await tool.getByLabel("Timestamp or date").click();
  const extra = tool.getByRole("group").filter({ hasText: "Also in" });
  await expect(extra).toContainText("Kolkata");
  await expect(extra).toContainText("GMT+5:30");
  await page.screenshot({ path: "test-results/time-zone.png" });
});
