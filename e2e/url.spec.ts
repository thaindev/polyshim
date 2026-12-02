import { expect, test, type Page } from "@playwright/test";

// The URL parser in a real WebKit: layout of long URLs and decoded values.

const JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0IiwiZXhwIjoxNzk2Mjk5MjAwfQ.c2ln";

async function openUrl(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => ["error", "warning"].includes(m.type()) && errors.push(m.text()));
  await page.addInitScript({ path: "e2e/tauri-mock.js" });
  await page.goto("/");
  await page.getByRole("button", { name: "URL Parser", exact: true }).click();
  return { tool: page.locator("[data-tool]:not([hidden])"), errors };
}

test("a very long URL scrolls in its box instead of pushing the rest away", async ({ page }) => {
  const { tool, errors } = await openUrl(page);
  // Values longer than the field, as tracking parameters often are.
  const query = Array.from({ length: 30 }, (_, i) => `p${i}=${"x9Kq2Lm7Zr".repeat(12)}`).join("&");
  const input = tool.getByLabel("URL to parse");
  await input.fill(`https://www.example.com/ajax/endpoint/?${query}`);
  const box = (await input.boundingBox())!;
  expect(box.height).toBeLessThan(200);
  expect(await input.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  // Parts are on screen.
  await expect(tool.getByRole("region", { name: "Parts" })).toBeInViewport();
  // Long values are one line each until focused.
  await expect(tool.getByLabel("Query value 2", { exact: true }).locator("..")).toHaveAttribute("data-more", "true");
  expect(errors).toEqual([]);
});

test("decodes a token in the fragment and goes into and back out of a nested URL", async ({ page }) => {
  const { tool, errors } = await openUrl(page);
  await tool.getByLabel("URL to parse").fill(`"https://sso.example.com/auth?redirect_uri=https%3A%2F%2Fapp.example.com%2Fcb%3Fx%3D1#id_token=${JWT}&expires_in=300"`);
  await expect(tool.getByText("5 minutes")).toBeVisible();
  await tool.getByRole("button", { name: "Show decoded id_token" }).click();
  await expect(tool.getByLabel("id_token payload")).toContainText('"sub": "1234"');

  await tool.getByRole("button", { name: "Parse redirect_uri as a URL" }).click();
  await expect(tool.getByLabel("URL to parse")).toHaveValue("https://app.example.com/cb?x=1");
  await tool.getByRole("button", { name: "Back to sso.example.com" }).click();
  await expect(tool.getByLabel("Query value 1")).toHaveValue("https://app.example.com/cb?x=1");
  expect(errors).toEqual([]);
});

test("keeps the rebuilt URL in view while parameters far down the list are edited", async ({ page }) => {
  const { tool, errors } = await openUrl(page);
  const query = Array.from({ length: 30 }, (_, i) => `p${i}=v${i}`).join("&");
  await tool.getByLabel("URL to parse").fill(`https://www.example.com/s?${query}`);
  const last = tool.getByLabel("Query value 30", { exact: true });
  await last.scrollIntoViewIfNeeded();
  await last.fill("changed");
  const card = tool.getByRole("region", { name: "Result URL" });
  await expect(card).toBeInViewport();
  await expect(card).toContainText("p29=changed");
  // It doesn't cover the row being edited.
  const [c, row] = [(await card.boundingBox())!, (await last.boundingBox())!];
  expect(c.y + c.height).toBeLessThanOrEqual(row.y);
  // The filter narrows the list.
  await tool.getByLabel("Filter query parameters").fill("p1");
  await expect(tool.getByText("11 of 30")).toBeVisible();
  expect(errors).toEqual([]);
});
