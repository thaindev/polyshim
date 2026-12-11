import { expect, test } from "@playwright/test";

// Notes in a real WebKit: notes survive a reload, and go to the tool that reads them.

test("keeps notes across a reload and opens one in the tool that reads it", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => ["error", "warning"].includes(m.type()) && errors.push(m.text()));
  await page.addInitScript({ path: "e2e/tauri-mock.js" });
  await page.goto("/");
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  const tool = page.locator("[data-tool=notes]");

  await tool.getByLabel("Note text").fill('{"user": "ann", "roles": ["admin"]}');
  await tool.getByRole("button", { name: "New note" }).click();
  await tool.getByLabel("Note text").fill("Bearer eyJhbGciOiJIUzI1NiJ9.a-very-long-token-that-should-be-cut-in-the-list-instead-of-wrapping");
  await tool.getByRole("button", { name: "Pin", exact: true }).click();
  await expect(tool.getByRole("status")).toContainText("Saved");
  await page.screenshot({ path: "test-results/notes.png" });

  await page.reload();
  await page.getByRole("button", { name: "Notes", exact: true }).click();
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
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  const tool = page.locator("[data-tool=notes]");
  await tool.getByLabel("Note text").fill("curl 'https://api.example.com/v1/users?page=2' -H 'accept: application/json'");
  const list = (await tool.getByRole("region", { name: "Notes" }).boundingBox())!;
  const note = (await tool.getByRole("region", { name: "Note", exact: true }).boundingBox())!;
  expect(note.y).toBeGreaterThan(list.y + list.height - 1);
  // Every action fits in the note's header.
  const copy = (await tool.getByRole("button", { name: "Copy" }).boundingBox())!;
  expect(copy.x + copy.width).toBeLessThanOrEqual(note.x + note.width);
  await page.screenshot({ path: "test-results/notes-narrow.png" });
});

test("Save to Notes keeps the result without leaving the tool", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => ["error", "warning"].includes(m.type()) && errors.push(m.text()));
  await page.addInitScript({ path: "e2e/tauri-mock.js" });
  await page.goto("/");
  await page.getByRole("button", { name: "cURL", exact: true }).click();
  const curl = page.locator("[data-tool=curl]");
  await curl.getByLabel("Pasted command").fill("curl https://api.example.com/v1/users -H 'accept: application/json'");
  await curl.getByRole("button", { name: "Save to Notes" }).click();
  await expect(curl.getByRole("button", { name: "Save to Notes" })).toHaveAttribute("title", "Saved to Notes");
  await expect(curl).toBeVisible();
  await page.screenshot({ path: "test-results/notes-save.png" });

  await page.getByRole("button", { name: "Notes", exact: true }).click();
  const tool = page.locator("[data-tool=notes]");
  await expect(tool.getByLabel("Note text")).toContainText('await fetch("https://api.example.com/v1/users"');
  await expect(tool.getByRole("status")).toContainText("Saved");
  await expect(page.getByRole("button", { name: "Notes", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("button", { name: "cURL", exact: true })).not.toHaveAttribute("aria-current", "page");
  await page.screenshot({ path: "test-results/notes-saved.png" });
  expect(errors).toEqual([]);
});

test("searching marks the matches, and ⌘F in a note finds in that note", async ({ page }) => {
  await page.addInitScript({ path: "e2e/tauri-mock.js" });
  await page.goto("/");
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  const tool = page.locator("[data-tool=notes]");
  const text = tool.getByLabel("Note text");
  // Pasted: the note's mode is guessed from the text, once (typed, it would be plain text).
  await text.click();
  await text.evaluate((el, data) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", data);
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  }, '{\n  "user": "ann",\n  "token": "abc"\n}');
  await expect(tool.getByRole("combobox", { name: "Language" })).toHaveValue("json");
  await expect(text.locator("[class*=ͼ]").first()).toBeVisible();
  await tool.getByRole("button", { name: "New note" }).click();
  await text.fill("deploy notes\nrun the job\nthen check the token expiry");

  await page.keyboard.press("Meta+f");
  await expect(tool.getByLabel("Find")).toBeFocused();
  await page.keyboard.press("Escape");

  await tool.getByLabel("Search notes").fill("token");
  const list = tool.getByRole("list", { name: "Saved notes" });
  await expect(list.locator("mark")).toHaveCount(2);
  await expect(list).toContainText("then check the token expiry");
  await expect(text.locator(".cm-searchMatch")).toHaveText(["token"]);
  await page.screenshot({ path: "test-results/notes-search.png" });
});

test("edits a note like code: several cursors, Tab, closing brackets, a language picked", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => ["error", "warning"].includes(m.type()) && errors.push(m.text()));
  await page.addInitScript({ path: "e2e/tauri-mock.js" });
  await page.goto("/");
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  const tool = page.locator("[data-tool=notes]");
  const text = tool.getByLabel("Note text");
  await text.fill("# Deploy\n\nSELECT id FROM users\nSELECT id FROM orders");

  // ⌥-click adds a cursor: typing goes to both lines.
  const lines = text.locator(".cm-line");
  await lines.nth(2).click({ position: { x: 1, y: 5 } });
  await lines.nth(3).click({ position: { x: 1, y: 5 }, modifiers: ["Alt"] });
  await page.keyboard.type("-- ");
  await expect(lines.nth(2)).toHaveText("-- SELECT id FROM users");
  await expect(lines.nth(3)).toHaveText("-- SELECT id FROM orders");

  // Tab indents, a bracket closes itself.
  await lines.nth(1).click();
  await page.keyboard.press("Tab");
  await page.keyboard.type("(");
  await expect(lines.nth(1)).toHaveText(/^\s+\(\)$/);

  // Typed: a plain note, until another mode is picked.
  const mode = tool.getByRole("radiogroup", { name: "Mode" });
  await expect(mode.getByRole("radio", { name: "Text" })).toHaveAttribute("aria-checked", "true");
  await mode.getByRole("radio", { name: "Code" }).click();
  await tool.getByRole("combobox", { name: "Language" }).selectOption("shell");
  await expect(text.locator("[class*=ͼ]").first()).toBeVisible();
  await expect(tool.getByRole("status")).toContainText("Saved");

  await tool.getByRole("button", { name: "Text settings" }).click();
  await tool.getByRole("radiogroup", { name: "Line wrap" }).getByRole("radio", { name: "Off" }).click();
  await page.keyboard.press("Escape");

  await page.reload();
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  await expect(mode.getByRole("radio", { name: "Code" })).toHaveAttribute("aria-checked", "true");
  await expect(tool.getByRole("combobox", { name: "Language" })).toHaveValue("shell");
  await tool.getByRole("button", { name: "Text settings" }).click();
  await expect(tool.getByRole("radiogroup", { name: "Line wrap" }).getByRole("radio", { name: "Off" })).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");

  await text.locator(".cm-line").nth(2).click();
  await page.keyboard.press("Meta+d");
  for (const theme of ["Light", "Dark"]) {
    await page.getByRole("radio", { name: theme }).click();
    await expect(page.getByRole("radio", { name: theme })).toHaveAttribute("aria-checked", "true");
    // Colors fade between themes.
    await page.waitForTimeout(400);
    await page.screenshot({ path: `test-results/notes-code-${theme.toLowerCase()}.png` });
  }
  expect(errors).toEqual([]);
});

test("formats JSON from ⇧⌘P on the selection, undone in one step", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => ["error", "warning"].includes(m.type()) && errors.push(m.text()));
  await page.addInitScript({ path: "e2e/tauri-mock.js" });
  await page.goto("/");
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  const tool = page.locator("[data-tool=notes]");
  const text = tool.getByLabel("Note text");
  await text.fill('response:\n{"id":1,"tags":["a"]}');
  const lines = text.locator(".cm-line");

  // Select the JSON line only.
  await lines.nth(1).click();
  await page.keyboard.press("Meta+ArrowLeft");
  await page.keyboard.press("Shift+Meta+ArrowRight");
  await page.keyboard.press("Shift+Meta+p");
  const palette = page.getByRole("dialog", { name: "Note commands" });
  await expect(palette).toContainText("On the selection");
  await palette.getByRole("combobox", { name: "Command" }).fill("format");
  await page.screenshot({ path: "test-results/notes-commands.png" });
  await page.keyboard.press("Enter");
  await expect(palette).toBeHidden();
  await expect(lines).toHaveText(["response:", "{", '  "id": 1,', '  "tags": [', '    "a"', "  ]", "}"]);

  await page.keyboard.press("Meta+z");
  await expect(lines).toHaveText(["response:", '{"id":1,"tags":["a"]}']);
  await expect(tool.getByRole("status")).toContainText("Saved");
  expect(errors).toEqual([]);
});

test("writes a Markdown note as a document, as Jira does: Markdown typed turns into what it marks", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => ["error", "warning"].includes(m.type()) && errors.push(m.text()));
  await page.addInitScript({ path: "e2e/tauri-mock.js" });
  await page.goto("/");
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  const tool = page.locator("[data-tool=notes]");
  await tool.getByRole("button", { name: "New note" }).click();
  await tool.getByRole("radiogroup", { name: "Mode" }).getByRole("radio", { name: "Markdown" }).click();
  const doc = tool.getByLabel("Note text");
  await doc.click();

  await page.keyboard.type("# Deploy NA");
  await page.keyboard.press("Enter");
  await page.keyboard.type("run the ");
  // ⌘B is bold here; the sidebar stays.
  await page.keyboard.press("Meta+b");
  await page.keyboard.type("job");
  await page.keyboard.press("Meta+b");
  await page.keyboard.type(" first, `make` it");
  await page.keyboard.press("Enter");
  await page.keyboard.type("[] check the token");
  await page.keyboard.press("Enter");
  await page.keyboard.type("ask ops");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.type("```json ");
  await page.keyboard.type('{"ok": true}');

  await expect(doc.locator("h1")).toHaveText("Deploy NA");
  await expect(doc.locator("strong")).toHaveText("job");
  await expect(doc.locator("p code")).toHaveText("make");
  await expect(doc.locator('ul[data-type="taskList"] > li > div')).toHaveText(["check the token", "ask ops"]);
  await expect(tool.getByRole("combobox", { name: "Code block language" })).toHaveValue("json");
  await expect(doc.locator("pre")).toHaveText('{"ok": true}');
  await expect(page.getByLabel("Search tools")).toBeVisible();
  // Ticking a task.
  await doc.getByRole("checkbox").first().click();
  await expect(doc.getByRole("checkbox").first()).toBeChecked();

  // A proportional font, sized from the text settings (a step larger than code: 12 + 3 by default).
  expect(await doc.evaluate((el) => getComputedStyle(el).fontFamily)).toContain("apple-system");
  await tool.getByRole("button", { name: "Text settings" }).click();
  const panel = tool.getByRole("group", { name: "Text settings" });
  await panel.getByRole("button", { name: "Larger" }).click();
  await panel.getByRole("button", { name: "Larger" }).click();
  await expect.poll(() => doc.locator("p").first().evaluate((el) => getComputedStyle(el).fontSize)).toBe("17px");
  await page.keyboard.press("Escape");
  for (const theme of ["Light", "Dark"]) {
    await page.getByRole("radio", { name: theme }).click();
    await expect(page.getByRole("radio", { name: theme })).toHaveAttribute("aria-checked", "true");
    await page.waitForTimeout(400);
    await page.screenshot({ path: `test-results/notes-markdown-${theme.toLowerCase()}.png` });
  }

  // Saved as Markdown: Text mode shows it as written.
  await expect(tool.getByRole("status")).toContainText("Saved");
  await tool.getByRole("radiogroup", { name: "Mode" }).getByRole("radio", { name: "Text" }).click();
  await expect(tool.getByLabel("Note text").locator(".cm-line")).toHaveText([
    "# Deploy NA",
    "",
    "run the **job** first, `make` it",
    "",
    "- [x] check the token",
    "- [ ] ask ops",
    "",
    "```json",
    '{"ok": true}',
    "```",
  ]);
  expect(errors).toEqual([]);
});

test("Markdown pasted into a Markdown note comes in formatted; a code block copies its code", async ({ page }) => {
  await page.addInitScript({ path: "e2e/tauri-mock.js" });
  await page.goto("/");
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  const tool = page.locator("[data-tool=notes]");
  await tool.getByRole("button", { name: "New note" }).click();
  await tool.getByRole("radiogroup", { name: "Mode" }).getByRole("radio", { name: "Markdown" }).click();
  const doc = tool.getByLabel("Note text");
  await doc.click();
  await doc.evaluate((el, data) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", data);
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  }, "## Rotate\n\n- [ ] old key\n\n```sh\nmake rotate\n```");
  await expect(doc.locator("h2")).toHaveText("Rotate");
  await expect(doc.getByRole("checkbox")).toHaveCount(1);
  await expect(tool.getByRole("combobox", { name: "Code block language" })).toHaveValue("sh");
  await expect(doc.locator("pre")).toHaveText("make rotate");
  // The language menu changes the block's language.
  await tool.getByRole("combobox", { name: "Code block language" }).selectOption("bash");
  await expect(tool.getByRole("combobox", { name: "Code block language" })).toHaveValue("bash");
});

test("lines pasted into a Markdown note are a paragraph each: a quote on one takes that line", async ({ page }) => {
  await page.addInitScript({ path: "e2e/tauri-mock.js" });
  await page.goto("/");
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  const tool = page.locator("[data-tool=notes]");
  await tool.getByRole("button", { name: "New note" }).click();
  await tool.getByRole("radiogroup", { name: "Mode" }).getByRole("radio", { name: "Markdown" }).click();
  const doc = tool.getByLabel("Note text");
  await doc.click();
  await doc.evaluate((el, data) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", data);
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  }, "#: 1\n     Đang trùng: useServiceFilter\n     Ở đâu: Packages/hooks");
  await expect(doc.locator(":scope > p")).toHaveText(["#: 1", "Đang trùng: useServiceFilter", "Ở đâu: Packages/hooks"]);
  await doc.getByText("Ở đâu").click();
  await page.keyboard.press("Meta+Shift+b");
  await expect(doc.locator("blockquote")).toHaveText("Ở đâu: Packages/hooks");
  // (and the empty line TipTap keeps after a quote at the end, to write on)
  await expect(doc.locator(":scope > p").filter({ hasText: /\S/ })).toHaveText(["#: 1", "Đang trùng: useServiceFilter"]);
});

test("a Markdown note keeps tables and images pasted in; a table grows from its tools, Tab goes cell to cell", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript({ path: "e2e/tauri-mock.js" });
  await page.goto("/");
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  const tool = page.locator("[data-tool=notes]");
  await tool.getByRole("button", { name: "New note" }).click();
  await tool.getByRole("radiogroup", { name: "Mode" }).getByRole("radio", { name: "Markdown" }).click();
  const doc = tool.getByLabel("Note text");
  await doc.click();
  const image = "data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20width='120'%20height='40'%3E%3Crect%20width='120'%20height='40'%20fill='%23e8743b'/%3E%3C/svg%3E";
  const pasted = [
    "### 1. FE lệch US & Figma",
    "",
    "| # | Màn | US | FE hiện tại | Chờ |",
    "|---|---|---|---|---|",
    "| 1 | Try Service | Dropdown **Version**, mặc định version active mới nhất | Không có dropdown | BE (NAND-11921) |",
    "| 2 | Detail | Search khi Enter **hoặc bấm icon** | Chỉ Enter | **FE** (`onSearch`) |",
    "",
    `Logo: ![logo](${image})`,
  ].join("\n");
  await doc.evaluate((el, data) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", data);
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  }, pasted);
  await expect(doc.locator("h3")).toHaveText("1. FE lệch US & Figma");
  await expect(doc.locator("th")).toHaveText(["#", "Màn", "US", "FE hiện tại", "Chờ"]);
  await expect(doc.locator("tr")).toHaveCount(3);
  await expect(doc.locator("td code")).toHaveText("onSearch");
  await expect(doc.getByRole("img", { name: "logo" })).toBeVisible();
  expect(await doc.getByRole("img", { name: "logo" }).evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(120);

  // Text selected in one cell copies as it reads, not as a table of one cell.
  await doc.locator("td").nth(2).click();
  const copied = await doc.evaluate((el) => {
    // The cell's text selected, as a drag across it selects it.
    const { editor } = el as HTMLElement & { editor: { state: { selection: { $from: { start(): number; end(): number } } }; commands: { setTextSelection(r: { from: number; to: number }): void } } };
    const { $from } = editor.state.selection;
    editor.commands.setTextSelection({ from: $from.start(), to: $from.end() });
    const clipboardData = new DataTransfer();
    el.dispatchEvent(new ClipboardEvent("copy", { clipboardData, bubbles: true, cancelable: true }));
    return clipboardData.getData("text/plain");
  });
  expect(copied).toBe("Dropdown Version, mặc định version active mới nhất");

  // Two cells dragged across: both tinted, their text still shown.
  const from = (await doc.locator("td").nth(6).boundingBox())!;
  const to = (await doc.locator("td").nth(7).boundingBox())!;
  await page.mouse.move(from.x + 10, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(to.x + 10, to.y + 10, { steps: 5 });
  await page.mouse.up();
  await expect(doc.locator("td.selectedCell")).toHaveCount(2);
  for (const theme of ["Light", "Dark"]) {
    await page.getByRole("radio", { name: theme }).click();
    await page.waitForTimeout(300);
    const cell = doc.locator("td.selectedCell").first();
    expect(await cell.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe("rgba(0, 0, 0, 0)");
    await page.screenshot({ path: `test-results/notes-cells-${theme.toLowerCase()}.png`, clip: { x: 540, y: 140, width: 560, height: 260 } });
  }

  // Tab goes to the next cell, and past the last adds a row. In a table, the Table button opens its menu.
  const tableButton = tool.getByRole("button", { name: "Table", exact: true });
  const tableMenu = tool.getByRole("group", { name: "Table" });
  await doc.locator("td").last().click();
  await expect(tableButton).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Tab");
  await expect(doc.locator("tr")).toHaveCount(4);
  await page.keyboard.type("3");
  await page.keyboard.press("Tab");
  await page.keyboard.type("List");
  const box = await doc.boundingBox();
  for (const theme of ["Light", "Dark"]) {
    await page.getByRole("radio", { name: theme }).click();
    await tableButton.click();
    await expect(tableMenu).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `test-results/notes-table-menu-${theme.toLowerCase()}.png` });
    // A click elsewhere closes it.
    await doc.locator("h3").click();
    await expect(tableMenu).toHaveCount(0);
    await doc.locator("td").last().click();
  }
  await tableButton.click();
  await tableMenu.getByRole("button", { name: "Add column after" }).click();
  // The toolbar kept its size: the note didn't move.
  expect(await doc.boundingBox()).toEqual(box);
  await expect(doc.locator("th")).toHaveCount(6);
  // Into the new column, then out with it.
  await page.keyboard.press("Tab");
  await tableButton.click();
  await tableMenu.getByRole("button", { name: "Delete column" }).click();
  await expect(doc.locator("th")).toHaveCount(5);

  for (const theme of ["Light", "Dark"]) {
    await page.getByRole("radio", { name: theme }).click();
    await expect(page.getByRole("radio", { name: theme })).toHaveAttribute("aria-checked", "true");
    await page.waitForTimeout(400);
    await page.screenshot({ path: `test-results/notes-table-${theme.toLowerCase()}.png` });
  }

  // Saved as Markdown, as it came: Text mode shows it as written.
  await expect(tool.getByRole("status")).toContainText("Saved");
  await tool.getByRole("radiogroup", { name: "Mode" }).getByRole("radio", { name: "Text" }).click();
  await expect(tool.getByLabel("Note text").locator(".cm-line")).toHaveText([
    "### 1. FE lệch US & Figma",
    "",
    "| # | Màn | US | FE hiện tại | Chờ |",
    "| --- | --- | --- | --- | --- |",
    "| 1 | Try Service | Dropdown **Version**, mặc định version active mới nhất | Không có dropdown | BE (NAND-11921) |",
    "| 2 | Detail | Search khi Enter **hoặc bấm icon** | Chỉ Enter | **FE** (`onSearch`) |",
    "| 3 | List | | | |",
    "",
    `Logo: ![logo](${image})`,
  ]);
  expect(errors).toEqual([]);
});

test("the Link button links the selection, and a horizontal rule goes in from the toolbar", async ({ page }) => {
  await page.addInitScript({ path: "e2e/tauri-mock.js" });
  await page.goto("/");
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  const tool = page.locator("[data-tool=notes]");
  await tool.getByRole("button", { name: "New note" }).click();
  await tool.getByRole("radiogroup", { name: "Mode" }).getByRole("radio", { name: "Markdown" }).click();
  const doc = tool.getByLabel("Note text");
  await doc.click();
  await page.keyboard.type("read the docs");
  await page.keyboard.press("Shift+Alt+ArrowLeft");
  await tool.getByRole("button", { name: "Link" }).click();
  const address = tool.getByRole("textbox", { name: "Link address" });
  await expect(address).toBeFocused();
  await address.fill("https://example.com/docs");
  for (const theme of ["Light", "Dark"]) {
    await page.getByRole("radio", { name: theme }).click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `test-results/notes-link-${theme.toLowerCase()}.png`, clip: { x: 540, y: 60, width: 560, height: 200 } });
  }
  await address.press("Enter");
  await expect(doc.locator("a")).toHaveText("docs");
  await expect(doc.locator("a")).toHaveAttribute("href", "https://example.com/docs");
  await expect(doc).toBeFocused();
  await page.keyboard.press("Meta+ArrowRight");
  await tool.getByRole("button", { name: "Horizontal rule" }).click();
  await expect(doc.locator("hr")).toHaveCount(1);
  await expect(tool.getByRole("status")).toContainText("Saved");
  await tool.getByRole("radiogroup", { name: "Mode" }).getByRole("radio", { name: "Text" }).click();
  await expect(tool.getByLabel("Note text").locator(".cm-line").first()).toHaveText("read the [docs](https://example.com/docs)");
  await expect(tool.getByLabel("Note text")).toContainText("---");

  // ⇧⌘P in a Markdown note says why nothing opened, until dismissed.
  await tool.getByRole("radiogroup", { name: "Mode" }).getByRole("radio", { name: "Markdown" }).click();
  await tool.getByLabel("Note text").click();
  await page.keyboard.press("Shift+Meta+p");
  const hint = tool.getByRole("note").filter({ hasText: "Commands (⇧⌘P)" });
  await expect(hint).toBeVisible();
  for (const theme of ["Light", "Dark"]) {
    await page.getByRole("radio", { name: theme }).click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `test-results/notes-hint-${theme.toLowerCase()}.png`, clip: { x: 220, y: 50, width: 880, height: 120 } });
  }
  await hint.getByRole("button", { name: "Dismiss" }).click();
  await expect(hint).toHaveCount(0);

  // Set to go 7 days after its last edit, from its own button; the list says how long it has.
  const expires = tool.getByRole("button", { name: "Delete after 7 days" });
  await expires.click();
  await expect(expires).toHaveAttribute("aria-pressed", "true");
  await expect(tool.getByRole("list", { name: "Saved notes" })).toContainText("7d left");
  await expect(tool.getByRole("button", { name: "More" })).toHaveCount(0);
  for (const theme of ["Light", "Dark"]) {
    await page.getByRole("radio", { name: theme }).click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `test-results/notes-expires-${theme.toLowerCase()}.png`, clip: { x: 220, y: 60, width: 880, height: 140 } });
  }
});

test("Tab indents in a Markdown note's code block, ⇧Tab outdents, and the cursor stays in the note", async ({ page }) => {
  await page.addInitScript({ path: "e2e/tauri-mock.js" });
  await page.goto("/");
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  const tool = page.locator("[data-tool=notes]");
  await tool.getByRole("button", { name: "New note" }).click();
  await tool.getByRole("radiogroup", { name: "Mode" }).getByRole("radio", { name: "Markdown" }).click();
  const doc = tool.getByLabel("Note text");
  await doc.click();
  await page.keyboard.type("```json ");
  await page.keyboard.type("{");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await page.keyboard.type('"a": 1');
  await expect(doc.locator("pre")).toHaveText('{\n  "a": 1');
  await expect(doc).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(doc.locator("pre")).toHaveText('{\n"a": 1');
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await page.keyboard.type("}");
  await expect(doc.locator("pre")).toHaveText('{\n  "a": 1\n}');
});

test("⌘F finds in a Markdown note; copying gives its text, and Raw shows it as Markdown", async ({ page }) => {
  await page.addInitScript({ path: "e2e/tauri-mock.js" });
  await page.goto("/");
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  const tool = page.locator("[data-tool=notes]");
  await tool.getByRole("button", { name: "New note" }).click();
  await tool.getByRole("radiogroup", { name: "Mode" }).getByRole("radio", { name: "Markdown" }).click();
  const doc = tool.getByLabel("Note text");
  await doc.click();
  await page.keyboard.type("## Deploy\n- run **the job**\ndeploy again");
  await expect(doc.locator("h2")).toHaveText("Deploy");

  await page.keyboard.press("Meta+f");
  const find = tool.getByRole("textbox", { name: "Find" });
  await expect(find).toBeFocused();
  await expect(tool.getByRole("searchbox", { name: "Search notes" })).not.toBeFocused();
  await page.keyboard.type("deploy");
  await expect(doc.locator(".find-match")).toHaveCount(2);
  await page.keyboard.press("Enter");
  await expect(tool.getByText("1 of 2")).toBeVisible();
  await page.keyboard.press("Meta+g");
  await expect(tool.getByText("2 of 2")).toBeVisible();
  for (const theme of ["Light", "Dark"]) {
    await page.getByRole("radio", { name: theme }).click();
    await expect(page.getByRole("radio", { name: theme })).toHaveAttribute("aria-checked", "true");
    await page.waitForTimeout(400);
    await page.screenshot({ path: `test-results/notes-find-${theme.toLowerCase()}.png`, clip: { x: 540, y: 60, width: 560, height: 220 } });
  }
  await find.focus();
  await page.keyboard.press("Escape");
  await expect(find).toBeHidden();
  await expect(doc).toBeFocused();

  await page.keyboard.press("Meta+a");
  const copied = await doc.evaluate((el) => {
    const clipboardData = new DataTransfer();
    el.dispatchEvent(new ClipboardEvent("copy", { clipboardData, bubbles: true, cancelable: true }));
    return clipboardData.getData("text/plain");
  });
  expect(copied).toBe("Deploy\nrun the job\ndeploy again");

  // Raw: the note as written, to copy as Markdown; remembered, and back to Preview.
  await tool.getByRole("radiogroup", { name: "Markdown view" }).getByRole("radio", { name: "Raw" }).click();
  await expect(tool.getByLabel("Note text").locator(".cm-line")).toHaveText(["## Deploy", "", "- run **the job**", "- deploy again"]);
  for (const theme of ["Light", "Dark"]) {
    await page.getByRole("radio", { name: theme }).click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `test-results/notes-raw-${theme.toLowerCase()}.png` });
  }
  await page.reload();
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  await expect(tool.getByRole("radio", { name: "Raw" })).toHaveAttribute("aria-checked", "true");
  await tool.getByRole("radio", { name: "Preview" }).click();
  await expect(tool.getByLabel("Note text").locator("h2")).toHaveText("Deploy");
});

test("switching a note to Markdown says first when editing would write it differently, and goes back", async ({ page }) => {
  await page.addInitScript({ path: "e2e/tauri-mock.js" });
  await page.goto("/");
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  const tool = page.locator("[data-tool=notes]");
  const text = tool.getByLabel("Note text");
  await text.fill("<b>keep</b> this_way_");
  const modes = tool.getByRole("radiogroup", { name: "Mode" });
  await modes.getByRole("radio", { name: "Code" }).click();
  await modes.getByRole("radio", { name: "Markdown" }).click();
  const notice = tool.getByRole("status").filter({ hasText: "Editing saves this note as Markdown" });
  await expect(notice).toBeVisible();
  for (const theme of ["Light", "Dark"]) {
    await page.getByRole("radio", { name: theme }).click();
    await expect(page.getByRole("radio", { name: theme })).toHaveAttribute("aria-checked", "true");
    await page.waitForTimeout(400);
    await page.screenshot({ path: `test-results/notes-reformat-${theme.toLowerCase()}.png`, clip: { x: 540, y: 140, width: 560, height: 200 } });
  }
  await notice.getByRole("button", { name: "Back to Code" }).click();
  await expect(modes.getByRole("radio", { name: "Code" })).toHaveAttribute("aria-checked", "true");
  await expect(tool.locator(".cm-content")).toHaveText("<b>keep</b> this_way_");
});

test("the sidebar collapses to icons and the list hides, leaving the note the room; ⌘P opens a note", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => ["error", "warning"].includes(m.type()) && errors.push(m.text()));
  await page.addInitScript({ path: "e2e/tauri-mock.js" });
  await page.goto("/");
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  const tool = page.locator("[data-tool=notes]");
  const text = tool.getByLabel("Note text");
  await text.fill("deploy steps\nrun the job");
  await tool.getByRole("button", { name: "New note" }).click();
  await text.fill("token\nexpires at noon");
  await expect(tool.getByRole("status")).toContainText("Saved");
  const noteWidth = async () => (await tool.getByRole("region", { name: "Note", exact: true }).boundingBox())!.width;
  const before = await noteWidth();

  await page.getByRole("button", { name: "Collapse the sidebar" }).click();
  await tool.getByRole("heading", { level: 1 }).click();
  // The list's own button hides it; the note's head keeps the count, to show it again.
  await tool.getByRole("region", { name: "Notes", exact: true }).getByRole("button", { name: "Hide the notes list" }).click();
  await expect(tool.getByRole("list", { name: "Saved notes" })).toBeHidden();
  const show = tool.getByRole("region", { name: "Note", exact: true }).getByRole("button", { name: "Show the notes list" });
  await expect(show).toHaveText("2");
  expect(await noteWidth()).toBeGreaterThan(before + 400);
  await show.click();
  await expect(tool.getByRole("list", { name: "Saved notes" })).toBeVisible();
  await tool.getByRole("heading", { level: 1 }).click();
  await page.keyboard.press("Alt+Meta+b");
  await expect(tool.getByRole("list", { name: "Saved notes" })).toBeHidden();
  // The title starts after the macOS window buttons (~92px from the left).
  const title = (await tool.getByRole("heading", { level: 1 }).boundingBox())!;
  expect(title.x).toBeGreaterThan(92);

  await page.keyboard.press("Meta+p");
  const quick = page.getByRole("dialog", { name: "Open a note" });
  await quick.getByRole("combobox", { name: "Note" }).fill("job");
  for (const theme of ["Light", "Dark"]) {
    if (await quick.isVisible()) await page.keyboard.press("Escape");
    await page.getByRole("radio", { name: theme }).click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `test-results/notes-focus-${theme.toLowerCase()}.png` });
    await page.keyboard.press("Meta+p");
    await quick.getByRole("combobox", { name: "Note" }).fill("job");
    await page.screenshot({ path: `test-results/notes-quick-open-${theme.toLowerCase()}.png` });
  }
  await page.keyboard.press("Enter");
  await expect(text).toContainText("run the job");
  // The note takes the keyboard on the next frame: after that, ⌘K.
  await expect(text).toBeFocused();

  // ⌘K opens the whole sidebar over the tool, to search.
  await page.keyboard.press("Meta+k");
  await expect(page.getByLabel("Search tools")).toBeFocused();
  await page.screenshot({ path: "test-results/sidebar-peek.png" });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Search tools" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("a long JSON note switches to Markdown without freezing the app", async ({ page }) => {
  await page.addInitScript({ path: "e2e/tauri-mock.js" });
  await page.goto("/");
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  const tool = page.locator("[data-tool=notes]");
  const mode = tool.getByRole("radiogroup", { name: "Mode" });
  // The Markdown editor loaded first: what's timed is reading the note, not loading the code.
  await tool.getByLabel("Note text").fill("warm up");
  await mode.getByRole("radio", { name: "Markdown" }).click();
  await expect(tool.locator(".ProseMirror")).toBeVisible();
  await page.keyboard.press("Meta+n");
  // ~240 KB, one paragraph to Markdown (no blank line), with [ ] and @ as a spec has them.
  const paths = Object.fromEntries(
    Array.from({ length: 1000 }, (_, i) => [`/items${i}/{id}`, { get: { tags: [`t${i % 9}`], summary: `Item ${i} <b>of</b> owner@example.com`, responses: { "200": { description: "OK" } } } }]),
  );
  const text = JSON.stringify({ swagger: "2.0", info: { title: "Big", version: "1" }, paths }, null, 2);
  await tool.getByLabel("Note text").click();
  await tool.locator(".cm-content").evaluate((el, data) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", data);
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  }, text);
  await mode.getByRole("radio", { name: "Text" }).click();
  // Timed around the click too: the page is busy until the note shows, and the click waits.
  const start = Date.now();
  await mode.getByRole("radio", { name: "Markdown" }).click();
  await expect(tool.locator(".ProseMirror")).toContainText("/items999/{id}");
  // It took ~8 s (WebKit's regexes reading the rest of the text at every piece); now under 1.
  expect(Date.now() - start).toBeLessThan(3000);
});

test("a wide table spreads past the text column; a narrow one stays in it", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.addInitScript({ path: "e2e/tauri-mock.js" });
  await page.goto("/");
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  const tool = page.locator("[data-tool=notes]");
  await tool.getByLabel("Note text").fill("x");
  await tool.getByRole("radiogroup", { name: "Mode" }).getByRole("radio", { name: "Markdown" }).click();
  const doc = tool.locator(".ProseMirror");
  await expect(doc).toBeVisible();
  const long = "a description long enough to need more room than the text column gives it, ".repeat(2);
  const markdown = [
    "A paragraph of text, in the column.",
    "",
    "| a | b |",
    "|---|---|",
    "| 1 | 2 |",
    "",
    "| # | Feature | Task | Description | SP |",
    "|---|---|---|---|---|",
    `| 1 | REQ001 | Integrate API for the user and members | ${long} | 0.5 |`,
  ].join("\n");
  await doc.click();
  await page.keyboard.press("Meta+a");
  await doc.evaluate((el, data) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", data);
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  }, markdown);
  const tables = doc.locator("table");
  await expect(tables).toHaveCount(2);
  const text = (await doc.locator("p").first().boundingBox())!;
  const narrow = (await tables.nth(0).boundingBox())!;
  const wide = (await tables.nth(1).boundingBox())!;
  const editor = (await doc.boundingBox())!;
  // The narrow one at the text's left edge.
  expect(Math.abs(narrow.x - text.x)).toBeLessThan(1);
  expect(narrow.width).toBeLessThan(text.width);
  // The wide one past the column on both sides, centered on it, inside the editor.
  expect(wide.width).toBeGreaterThan(text.width + 100);
  expect(wide.x).toBeLessThan(text.x);
  expect(Math.abs(wide.x + wide.width / 2 - (text.x + text.width / 2))).toBeLessThan(2);
  expect(wide.x).toBeGreaterThanOrEqual(editor.x);
  expect(wide.x + wide.width).toBeLessThanOrEqual(editor.x + editor.width);
  for (const theme of ["Light", "Dark"]) {
    await page.getByRole("radio", { name: theme }).click();
    await page.screenshot({ path: `test-results/notes-wide-table-${theme.toLowerCase()}.png` });
  }
});

test("⌘-click on a link in a Markdown note opens it in the browser; a plain click puts the cursor in it", async ({ page }) => {
  await page.addInitScript({ path: "e2e/tauri-mock.js" });
  await page.goto("/");
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  const tool = page.locator("[data-tool=notes]");
  await tool.getByLabel("Note text").fill("read the [docs](https://example.com/docs) today");
  await tool.getByRole("radiogroup", { name: "Mode" }).getByRole("radio", { name: "Markdown" }).click();
  const link = tool.locator(".ProseMirror a");
  await expect(link).toHaveText("docs");
  const opened = () => page.evaluate(() => (window as unknown as { __opened?: string[] }).__opened ?? []);
  await link.click();
  expect(await opened()).toEqual([]);
  await link.click({ modifiers: ["Meta"] });
  await expect.poll(opened).toEqual(["https://example.com/docs"]);
  // The note is as it was: the click opened, it didn't edit.
  await tool.getByRole("radio", { name: "Raw" }).click();
  await expect(tool.getByLabel("Note text")).toContainText("read the [docs](https://example.com/docs) today");
});

test("a link shows the hand only while ⌘ is held (⌘-click opens it; a click edits)", async ({ page }) => {
  await page.addInitScript({ path: "e2e/tauri-mock.js" });
  await page.goto("/");
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  const tool = page.locator("[data-tool=notes]");
  await tool.getByLabel("Note text").fill("read the [docs](https://example.com/docs)");
  await tool.getByRole("radiogroup", { name: "Mode" }).getByRole("radio", { name: "Markdown" }).click();
  const link = tool.locator(".ProseMirror a");
  const cursor = () => link.evaluate((el) => getComputedStyle(el).cursor);
  await link.hover();
  expect(await cursor()).not.toBe("pointer");
  await page.keyboard.down("Meta");
  await expect.poll(cursor).toBe("pointer");
  await page.keyboard.up("Meta");
  await expect.poll(cursor).not.toBe("pointer");
});

test("a deleted note goes to the Trash, survives a reload there read only, and comes back as it was", async ({ page }) => {
  await page.addInitScript({ path: "e2e/tauri-mock.js" });
  await page.goto("/");
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  const tool = page.locator("[data-tool=notes]");
  const list = tool.getByRole("list", { name: "Saved notes" });

  await tool.getByLabel("Note text").fill("Old token\nabc");
  await tool.getByRole("button", { name: "Pin", exact: true }).click();
  await tool.getByRole("button", { name: "New note" }).click();
  await tool.getByLabel("Note text").fill("Keep me");
  await list.getByRole("button", { name: /Old token/ }).focus();
  await page.keyboard.press("Backspace");
  await expect(list.getByRole("button")).toHaveCount(1);
  await expect(tool.getByRole("status")).toContainText("Saved");

  await page.reload();
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  await tool.getByRole("button", { name: "Trash, 1 note" }).click();
  await expect(list.getByRole("button", { name: /Old token/ })).toContainText("7d left");
  // Read only: typing changes nothing.
  await tool.getByLabel("Note text").click();
  await page.keyboard.type("x");
  await expect(tool.getByLabel("Note text")).toHaveText("Old tokenabc");
  await page.screenshot({ path: "test-results/notes-trash.png" });

  await tool.getByRole("button", { name: "Restore" }).click();
  await expect(list.getByRole("button")).toHaveCount(2);
  await expect(tool.getByLabel("Note title")).toHaveValue("Old token");
  await expect(list.getByRole("button").first()).toContainText("Old token");
  await expect(list.getByLabel("Pinned")).toHaveCount(1);
});
