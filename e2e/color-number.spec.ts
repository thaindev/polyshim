import { expect, test, type Page } from "@playwright/test";

// Color and Number Base in a real WebKit: layout, the system color picker, no console errors.

async function openTool(page: Page, name: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => ["error", "warning"].includes(m.type()) && errors.push(m.text()));
  await page.addInitScript({ path: "e2e/tauri-mock.js" });
  await page.goto("/");
  await page.getByRole("button", { name, exact: true }).click();
  return { errors };
}

test("Color: formats, contrast, see-through colors", async ({ page }) => {
  const { errors } = await openTool(page, "Color");
  const tool = page.locator("[data-tool=color]");
  await tool.getByRole("textbox", { name: "Color", exact: true }).fill("#ff5733");
  await expect(tool.getByRole("region", { name: "Formats" })).toContainText("oklch(68% 0.21 33.7)");
  await page.screenshot({ path: "test-results/color.png" });
  await tool.getByRole("textbox", { name: "Color", exact: true }).fill("rgba(37, 99, 235, 0.5)");
  await page.getByRole("radio", { name: "Light" }).click();
  await page.screenshot({ path: "test-results/color-alpha-light.png" });
  // The picker shows the color as #rrggbb.
  await expect(tool.getByLabel("Pick a color")).toHaveValue("#2563eb");
  expect(errors).toEqual([]);
});

test("Number Base: bases, fixed width, sizes", async ({ page }) => {
  const { errors } = await openTool(page, "Number Base");
  const tool = page.locator("[data-tool=number]");
  await tool.getByRole("textbox", { name: "Number" }).fill("-559038737");
  await tool.getByRole("radio", { name: "32" }).click();
  await expect(tool.getByRole("region", { name: "As a 32-bit integer" })).toContainText("0xDEADBEEF");
  await page.screenshot({ path: "test-results/number.png" });
  await page.setViewportSize({ width: 720, height: 700 });
  await tool.getByRole("textbox", { name: "Number" }).fill("123456789012345678901234567890");
  await page.screenshot({ path: "test-results/number-narrow.png" });
  expect(errors).toEqual([]);
});
