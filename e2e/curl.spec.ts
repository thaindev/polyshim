import { expect, test, type Locator, type Page } from "@playwright/test";

// The cURL tool in a real WebKit: what jsdom can't check (layout, CodeMirror
// rendering and highlighting, focus and keyboard, the clamped fields).

const TOKEN = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0IiwibmFtZSI6IkFubiIsImV4cCI6MTc5NjA5OTc4MH0.c2ln";
const CHROME = `curl 'https://api.example.com/v1/orders?status=open&page=2' \\
  -H 'accept: application/json, text/plain, */*' \\
  -H 'accept-language: en-US,en;q=0.9' \\
  -H 'authorization: Bearer ${TOKEN}' \\
  -H 'content-type: application/json' \\
  -b 'sid=abc123; theme=dark; _ga=GA1.1.123456789.1700000000' \\
  -H 'origin: https://app.example.com' \\
  -H 'priority: u=1, i' \\
  -H 'referer: https://app.example.com/orders' \\
  -H 'sec-ch-ua: "Chromium";v="131", "Not_A Brand";v="24"' \\
  -H 'sec-ch-ua-mobile: ?0' \\
  -H 'sec-fetch-dest: empty' \\
  -H 'sec-fetch-mode: cors' \\
  -H 'sec-fetch-site: same-site' \\
  -H 'user-agent: Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' \\
  --data-raw '{"item":"book","qty":2}'`;

interface Tool {
  page: Page;
  tool: Locator;
  errors: string[];
}

async function openCurl(page: Page): Promise<Tool> {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => ["error", "warning"].includes(m.type()) && errors.push(m.text()));
  await page.addInitScript({ path: "e2e/tauri-mock.js" });
  // The clipboard: a stand-in that records what is copied and returns what a test sets.
  await page.addInitScript(() => {
    const w = window as unknown as { __clipboard: string };
    w.__clipboard = "";
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (t: string) => void (w.__clipboard = t), readText: async () => w.__clipboard },
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "cURL", exact: true }).click();
  return { page, tool: page.locator("[data-tool]:not([hidden])"), errors };
}

/** Pastes into the empty command box, as ⌘V does: the form then shows. */
async function paste({ tool }: Tool, command: string) {
  const box = tool.getByLabel("Pasted command", { exact: true });
  await box.dispatchEvent("paste");
  await box.fill(command);
  await expect(tool.getByRole("tablist", { name: "Request parts" })).toBeVisible();
}

const code = (t: Tool) => t.tool.locator('[aria-label="Generated code"]');

test("reads a browser's command into a form, with highlighted code beside it", async ({ page }) => {
  const t = await openCurl(page);
  await paste(t, CHROME);
  await expect(t.tool.getByRole("tab", { name: "Params 2" })).toBeVisible();
  await expect(t.tool.getByRole("tab", { name: "Body JSON" })).toBeVisible();
  await expect(t.tool.getByRole("tab", { name: "Auth Bearer" })).toBeVisible();

  // All tabs fit the half-width pane: the last one ends inside the strip.
  const strip = await t.tool.getByRole("tablist").boundingBox();
  const last = await t.tool.getByRole("tab", { name: /Options/ }).boundingBox();
  expect(last!.x + last!.width).toBeLessThanOrEqual(strip!.x + strip!.width);

  // Code is there and colored (the language mode loads on demand).
  await expect(code(t)).toContainText('const response = await fetch("https://api.example.com/v1/orders?status=open&page=2"');
  await expect.poll(() => code(t).locator("span").count()).toBeGreaterThan(10);

  // Browser headers are folded away; the four that matter show.
  await expect(t.tool.getByRole("button", { name: /Browser headers/ })).toHaveAttribute("aria-expanded", "false");
  await expect(t.tool.getByLabel(/^Header name \d+$/)).toHaveCount(4);
  expect(t.errors).toEqual([]);
});

test("long values stay one line until focused, then grow up to a limit", async ({ page }) => {
  const t = await openCurl(page);
  const query = Array.from({ length: 30 }, (_, i) => `p${i}=${"x9Kq2Lm7Zr".repeat(6)}`).join("&");
  await paste(t, `curl 'https://www.example.com/ajax/endpoint/?${query}' -H 'Authorization: Bearer ${TOKEN}'`);

  const url = t.tool.getByLabel("URL", { exact: true });
  const oneLine = (await url.boundingBox())!.height;
  expect(oneLine).toBeLessThan(40);
  await expect(url.locator("..")).toHaveAttribute("data-more", "true");
  // The tabs stay right under it.
  const tabs = (await t.tool.getByRole("tablist").boundingBox())!;
  expect(tabs.y).toBeLessThan(400);

  await url.focus();
  const grown = (await url.boundingBox())!.height;
  expect(grown).toBeGreaterThan(oneLine * 3);
  expect(grown).toBeLessThan(oneLine * 7);
  await t.tool.getByRole("tab", { name: /Headers/ }).click();
  await expect.poll(async () => (await url.boundingBox())!.height).toBe(oneLine);

  // A long header value too.
  await expect(t.tool.getByLabel("Header value 1").locator("..")).toHaveAttribute("data-more", "true");
  expect(t.errors).toEqual([]);
});

test("writes every language, highlighted, and remembers the one picked", async ({ page }) => {
  const t = await openCurl(page);
  await paste(t, "curl -L https://a.com/x -H 'X-A: 1' -d 'a=1'");
  const first: Record<string, string> = {
    fetch: "const response = await fetch(",
    axios: 'import axios from "axios";',
    python: "import requests",
    csharp: "using System.Net.Http.Headers;",
    go: "package main",
    powershell: "# PowerShell 7+ (pwsh)",
    curl: "curl https://a.com/x",
  };
  for (const [language, line] of Object.entries(first)) {
    await t.tool.getByLabel("Language").selectOption(language);
    await expect(code(t).locator(".cm-line").first()).toContainText(line);
    await expect.poll(() => code(t).locator("span").count(), { message: `${language} is highlighted` }).toBeGreaterThan(2);
  }
  await t.tool.getByLabel("Language").selectOption("python");
  await page.reload();
  await page.getByRole("button", { name: "cURL", exact: true }).click();
  await paste(t, "curl https://a.com");
  await expect(t.tool.getByLabel("Language")).toHaveValue("python");
  expect(t.errors).toEqual([]);
});

test("undoes and redoes with ⌘Z / ⇧⌘Z, and copies the code with ⇧⌘C", async ({ page }) => {
  const t = await openCurl(page);
  await paste(t, "curl https://a.com -H 'X-A: 1' -H 'X-B: 2'");
  await t.tool.getByRole("button", { name: "Remove X-A" }).click();
  await expect(t.tool.getByLabel("Header name 1")).toHaveValue("X-B");

  await page.keyboard.press("Meta+z");
  await expect(t.tool.getByLabel("Header name 1")).toHaveValue("X-A");
  await page.keyboard.press("Meta+Shift+z");
  await expect(t.tool.getByLabel("Header name 1")).toHaveValue("X-B");

  // ⌘Z in a field undoes its own typing, not the request.
  await t.tool.getByLabel("Header value 1").fill("22");
  await t.tool.getByLabel("Header value 1").press("Meta+z");
  await expect(t.tool.getByLabel("Header name 1")).toHaveValue("X-B");

  await page.locator("body").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("Meta+Shift+c");
  await expect.poll(() => page.evaluate(() => (window as unknown as { __clipboard: string }).__clipboard)).toContain('"X-B"');
  expect(t.errors).toEqual([]);
});

test("pastes from the clipboard, hides secrets, and turns line wrapping off", async ({ page }) => {
  const t = await openCurl(page);
  await page.evaluate((c) => ((window as unknown as { __clipboard: string }).__clipboard = c), CHROME);
  await t.tool.getByRole("button", { name: /Paste from clipboard/ }).click();
  await expect(t.tool.getByRole("tablist", { name: "Request parts" })).toBeVisible();

  await t.tool.getByRole("button", { name: "Hide secrets" }).click();
  await expect(code(t)).toContainText("process.env.TOKEN");
  await expect(code(t)).toContainText("process.env.COOKIE");
  await expect(code(t)).not.toContainText(TOKEN);

  // The labelled element is CodeMirror's content: it carries the wrapping class.
  await expect(code(t)).toHaveClass(/cm-lineWrapping/);
  await t.tool.getByRole("button", { name: "Wrap long lines" }).click();
  await expect(code(t)).not.toHaveClass(/cm-lineWrapping/);
  expect(t.errors).toEqual([]);
});

test("bulk-edits headers pasted from DevTools", async ({ page }) => {
  const t = await openCurl(page);
  await paste(t, "curl https://a.com -H 'X-A: 1'");
  await t.tool.getByRole("button", { name: /Bulk edit/ }).click();
  const bulk = t.tool.getByLabel("Headers as text");
  await expect(bulk).toBeFocused();
  await bulk.fill(":authority: a.com\n:method: GET\naccept: */*\n# x-a: 1\ncookie: s=1");
  await t.tool.getByRole("radio", { name: "Command" }).click();
  await expect(t.tool.getByLabel("Pasted command", { exact: true })).toHaveValue("curl https://a.com \\\n  -H 'accept: */*' \\\n  -H 'cookie: s=1'");
  expect(t.errors).toEqual([]);
});

test("carries a timeout and the redirect choice into the code", async ({ page }) => {
  const t = await openCurl(page);
  await paste(t, "curl https://a.com");
  await expect(code(t)).toContainText('redirect: "manual"');
  await t.tool.getByRole("tab", { name: /Options/ }).click();
  await t.tool.getByRole("checkbox", { name: /Follow redirects/ }).check();
  await t.tool.getByLabel("Timeout (--max-time)").fill("2.5");
  await expect(code(t)).not.toContainText("redirect");
  await expect(code(t)).toContainText("AbortSignal.timeout(2500)");
  await expect(t.tool.getByRole("tab", { name: "Options -L -m 2.5" })).toBeVisible();
  expect(t.errors).toEqual([]);
});

test("keeps the layout inside a narrow window", async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 620 });
  const t = await openCurl(page);
  await paste(t, CHROME);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  // The tab strip scrolls rather than spilling out of the pane.
  const pane = (await t.tool.getByRole("region", { name: "Request" }).boundingBox())!;
  const strip = (await t.tool.getByRole("tablist").boundingBox())!;
  expect(strip.x + strip.width).toBeLessThanOrEqual(pane.x + pane.width + 1);
  expect(t.errors).toEqual([]);
});

test("reads fetch and PowerShell copies too", async ({ page }) => {
  const t = await openCurl(page);
  await paste(t, `fetch("https://api.example.com/v1/me", {\n  "headers": { "accept": "*/*", "cookie": "sid=1" },\n  "body": null,\n  "method": "GET"\n});`);
  await expect(t.tool.getByLabel("URL", { exact: true })).toHaveValue("https://api.example.com/v1/me");
  await expect(page.getByRole("status")).toContainText("Read as fetch");

  await t.tool.getByRole("button", { name: /Clear/ }).click();
  await paste(t, `$session = New-Object Microsoft.PowerShell.Commands.WebRequestSession\n$session.Cookies.Add((New-Object System.Net.Cookie("sid", "1", "/", "a.com")))\nInvoke-WebRequest -UseBasicParsing -Uri "https://a.com/x" \`\n-Method "POST" \`\n-WebSession $session \`\n-ContentType "application/json" \`\n-Body "{\`"a\`":1}"`);
  await expect(t.tool.getByRole("tab", { name: "Body JSON" })).toBeVisible();
  await expect(page.getByRole("status")).toContainText("Read as PowerShell");
  await t.tool.getByLabel("Language").selectOption("powershell");
  await expect(code(t)).toContainText("Invoke-WebRequest @params");
  expect(t.errors).toEqual([]);
});
