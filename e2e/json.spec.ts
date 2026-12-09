import { expect, test } from "@playwright/test";

// Text copied from a web page or a chat can hold characters that look like a line break or a
// space (U+2028 …) and that JSON doesn't take: the editor shows them, the error names them, Fix replaces them.
test("an invisible character is shown, named and fixed", async ({ page }) => {
  await page.addInitScript({ path: "e2e/tauri-mock.js" });
  // The mock's parser gives no position; Rust's points at the character, as here.
  await page.addInitScript(() => {
    const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke: (cmd: string, args: unknown, options: unknown) => unknown } }).__TAURI_INTERNALS__;
    const invoke = internals.invoke;
    internals.invoke = (cmd, args, options) => {
      if (cmd === "json_format") {
        const text = new TextDecoder().decode(args as ArrayBuffer);
        const at = text.indexOf(String.fromCharCode(0x2028));
        if (at >= 0) {
          const before = text.slice(0, at).split("\n");
          const line = before.length;
          const column = before.at(-1)!.length + 1;
          throw { code: "invalidJson", message: `line ${line}, column ${column}: key must be a string`, line, column };
        }
      }
      return invoke(cmd, args, options);
    };
  });
  await page.goto("/");
  await page.getByRole("button", { name: "JSON", exact: true }).click();
  const tool = page.locator("[data-tool=json]");
  const ls = String.fromCharCode(0x2028);
  const input = `{\n  "status": false,${ls}  "city": "Riyadh",${ls}  "postCode": "12611"\n}`;
  await tool.getByLabel("JSON input").focus();
  await page.keyboard.insertText(input);

  await expect(tool.getByRole("alert")).toContainText("The character there is U+2028 (line separator, shown as •)");
  await expect(tool.locator(".cm-specialChar")).toHaveCount(2);
  for (const theme of ["Light", "Dark"]) {
    await page.getByRole("radio", { name: theme }).click();
    await expect(page.getByRole("radio", { name: theme })).toHaveAttribute("aria-checked", "true");
    // Colors fade between themes.
    await page.waitForTimeout(400);
    await page.screenshot({ path: `test-results/json-invisible-${theme.toLowerCase()}.png` });
  }

  await tool.getByRole("button", { name: /Fix & format/ }).click();
  await expect(tool.getByRole("status")).toContainText("Valid JSON");
  await expect(tool.locator(".cm-specialChar")).toHaveCount(0);
});
