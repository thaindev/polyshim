import { expect, test } from "@playwright/test";

// The keyboard shortcuts list in a real WebKit: ⌘/ opens it, Esc closes it.
test("⌘/ shows the keyboard shortcuts, the open tool's first", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript({ path: "e2e/tauri-mock.js" });
  await page.goto("/");
  await page.getByRole("button", { name: "cURL", exact: true }).click();
  await page.keyboard.press("Meta+/");
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("heading", { level: 3 }).first()).toContainText("cURL");
  await expect(dialog.getByRole("button", { name: "Close" })).not.toBeFocused();
  await page.screenshot({ path: "test-results/shortcuts.png" });
  // Other tools' shortcuts are folded away.
  await expect(dialog.getByText("New note")).toBeHidden();
  await dialog.getByText("Other tools").click();
  await expect(dialog.getByText("New note")).toBeVisible();
  await page.screenshot({ path: "test-results/shortcuts-others.png" });
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  expect(errors).toEqual([]);
});
