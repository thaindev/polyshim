import { expect, test } from "@playwright/test";
import { PETSTORE_3 } from "../src/modules/openapi/model/fixtures";

// The OpenAPI tool in a real WebKit: CodeMirror showing the types, layout in both themes, and an
// endpoint handed to the cURL tool.

test("lists a spec's endpoints, opens one with its types, and hands it to cURL", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => ["error", "warning"].includes(m.type()) && errors.push(m.text()));
  await page.addInitScript({ path: "e2e/tauri-mock.js" });
  await page.goto("/");
  await page.getByRole("button", { name: "OpenAPI", exact: true }).click();
  const tool = page.locator("[data-tool=openapi]");

  await tool.getByLabel("Spec text").fill(JSON.stringify(PETSTORE_3, null, 2));
  await expect(page.getByRole("status")).toContainText("OpenAPI 3.0.3 · 4 endpoints");
  await tool.getByRole("button", { name: /^POST\s*\/pets/ }).click();
  const body = tool.getByRole("region", { name: "Request body" });
  await expect(body.locator(".cm-content")).toContainText("type Body = Pet;");
  await tool.getByRole("button", { name: /^GET\s*\/pets/ }).click();
  await expect(tool.getByRole("region", { name: "Parameters" })).toContainText("X-Trace");
  for (const theme of ["Light", "Dark"]) {
    await page.getByRole("radio", { name: theme }).click();
    await expect(page.getByRole("radio", { name: theme })).toHaveAttribute("aria-checked", "true");
    await page.waitForTimeout(300);
    await page.screenshot({ path: `test-results/openapi-${theme.toLowerCase()}.png` });
  }

  await tool.getByRole("button", { name: "Open in cURL" }).click();
  const curl = page.locator("[data-tool=curl]");
  await expect(curl).toBeVisible();
  await expect(curl.locator('[aria-label="Generated code"]')).toContainText("X-Trace");
  expect(errors).toEqual([]);
});

test("opens a spec kept in Notes", async ({ page }) => {
  await page.addInitScript({ path: "e2e/tauri-mock.js" });
  await page.goto("/");
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  const notes = page.locator("[data-tool=notes]");
  await notes.getByLabel("Note text").fill("openapi: 3.0.3\ninfo:\n  title: Mini\n  version: '1'\npaths:\n  /ping:\n    get:\n      responses:\n        '200':\n          description: OK\n");
  await notes.getByRole("button", { name: "Open in OpenAPI" }).click();
  const tool = page.locator("[data-tool=openapi]");
  await expect(tool).toBeVisible();
  await expect(tool.getByRole("button", { name: /^GET\s*\/ping/ })).toBeVisible();
  await expect(page.getByRole("status")).toContainText("OpenAPI 3.0.3 · 1 endpoint");
});
