import { expect, test } from "@playwright/test";

// Text Diff has its result under the two panes: stacked in a narrow window, they must not spill over it.
test("a narrow window stacks the panes above the result, without overlap", async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 900 });
  await page.addInitScript({ path: "e2e/tauri-mock.js" });
  await page.goto("/");
  await page.getByRole("button", { name: "Text Diff", exact: true }).click();
  const tool = page.locator("[data-tool=diff]");
  const text = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join("\n");
  await tool.getByLabel("Original text").fill(text);
  await tool.getByLabel("Changed text").fill(text.replace("line 5", "line five"));
  const result = tool.getByRole("region", { name: "Differences" });
  await expect(result).toBeVisible();
  const changed = (await tool.getByRole("region", { name: "Changed" }).boundingBox())!;
  expect(changed.y + changed.height).toBeLessThanOrEqual((await result.boundingBox())!.y);
});
