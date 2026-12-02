import { expect, test } from "@playwright/test";

// Scratch in a real WebKit: notes survive a reload, and go to the tool that reads them.

test("keeps notes across a reload and opens one in the tool that reads it", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => ["error", "warning"].includes(m.type()) && errors.push(m.text()));
  await page.addInitScript({ path: "e2e/tauri-mock.js" });
  await page.goto("/");
  await page.getByRole("button", { name: "Scratch", exact: true }).click();
  const tool = page.locator("[data-tool=scratch]");

  await tool.getByLabel("Note text").fill('{"user": "ann", "roles": ["admin"]}');
  await tool.getByRole("button", { name: "New" }).click();
  await tool.getByLabel("Note text").fill("Bearer eyJhbGciOiJIUzI1NiJ9.a-very-long-token-that-should-be-cut-in-the-list-instead-of-wrapping");
  await tool.getByRole("button", { name: "Pin", exact: true }).click();
  await expect(tool.getByRole("status")).toContainText("Saved");
  await page.screenshot({ path: "test-results/scratch.png" });

  await page.reload();
  await page.getByRole("button", { name: "Scratch", exact: true }).click();
  const list = tool.getByRole("list", { name: "Saved notes" });
  await expect(list.getByRole("button")).toHaveCount(2);
  await list.getByRole("button", { name: /user/ }).click();
  await tool.getByRole("button", { name: "Open in JSON" }).click();
  const json = page.locator("[data-tool=json]");
  await expect(json).toBeVisible();
  await expect(json.locator(".cm-content").first()).toContainText('"roles": ["admin"]');
  expect(errors).toEqual([]);
});

test("a narrow window puts the list above the note", async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 640 });
  await page.addInitScript({ path: "e2e/tauri-mock.js" });
  await page.goto("/");
  await page.getByRole("button", { name: "Scratch", exact: true }).click();
  const tool = page.locator("[data-tool=scratch]");
  await tool.getByLabel("Note text").fill("curl 'https://api.example.com/v1/users?page=2' -H 'accept: application/json'");
  const list = (await tool.getByRole("region", { name: "Notes" }).boundingBox())!;
  const note = (await tool.getByRole("region", { name: "Note", exact: true }).boundingBox())!;
  expect(note.y).toBeGreaterThan(list.y + list.height - 1);
  // Every action fits in the note's header.
  const copy = (await tool.getByRole("button", { name: "Copy" }).boundingBox())!;
  expect(copy.x + copy.width).toBeLessThanOrEqual(note.x + note.width);
  await page.screenshot({ path: "test-results/scratch-narrow.png" });
});

test("Save to Scratch keeps the result without leaving the tool", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => ["error", "warning"].includes(m.type()) && errors.push(m.text()));
  await page.addInitScript({ path: "e2e/tauri-mock.js" });
  await page.goto("/");
  await page.getByRole("button", { name: "cURL", exact: true }).click();
  const curl = page.locator("[data-tool=curl]");
  await curl.getByLabel("Pasted command").fill("curl https://api.example.com/v1/users -H 'accept: application/json'");
  await curl.getByRole("button", { name: "Save to Scratch" }).click();
  await expect(curl.getByRole("button", { name: "Save to Scratch" })).toHaveAttribute("title", "Saved to Scratch");
  await expect(curl).toBeVisible();
  await page.screenshot({ path: "test-results/scratch-save.png" });

  await page.getByRole("button", { name: "Scratch", exact: true }).click();
  const tool = page.locator("[data-tool=scratch]");
  await expect(tool.getByLabel("Note text")).toContainText('await fetch("https://api.example.com/v1/users"');
  await expect(tool.getByRole("status")).toContainText("Saved");
  await expect(page.getByRole("button", { name: "Scratch", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("button", { name: "cURL", exact: true })).not.toHaveAttribute("aria-current", "page");
  await page.screenshot({ path: "test-results/scratch-saved.png" });
  expect(errors).toEqual([]);
});

test("searching marks the matches, and ⌘F in a note finds in that note", async ({ page }) => {
  await page.addInitScript({ path: "e2e/tauri-mock.js" });
  await page.goto("/");
  await page.getByRole("button", { name: "Scratch", exact: true }).click();
  const tool = page.locator("[data-tool=scratch]");
  const text = tool.getByLabel("Note text");
  await text.fill('{\n  "user": "ann",\n  "token": "abc"\n}');
  // Colored as JSON.
  await expect(text.locator("[class*=ͼ]").first()).toBeVisible();
  await tool.getByRole("button", { name: "New" }).click();
  await text.fill("deploy notes\nrun the job\nthen check the token expiry");

  await page.keyboard.press("Meta+f");
  await expect(tool.getByLabel("Find")).toBeFocused();
  await page.keyboard.press("Escape");

  await tool.getByLabel("Search notes").fill("token");
  const list = tool.getByRole("list", { name: "Saved notes" });
  await expect(list.locator("mark")).toHaveCount(2);
  await expect(list).toContainText("then check the token expiry");
  await expect(text.locator(".cm-searchMatch")).toHaveText(["token"]);
  await page.screenshot({ path: "test-results/scratch-search.png" });
});
