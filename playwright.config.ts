import { defineConfig, devices } from "@playwright/test";

// UI tests in WebKit (the engine of the macOS app's WKWebView), against the
// Vite dev server on its own port so a running `tauri dev` (1420) is left alone.
// The Rust backend is stood in for by e2e/tauri-mock.js.
const PORT = 1430;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1100, height: 720 },
    trace: "retain-on-failure",
  },
  projects: [{ name: "webkit", use: { ...devices["Desktop Safari"], viewport: { width: 1100, height: 720 } } }],
  webServer: {
    command: `pnpm vite --port ${PORT} --strictPort --bypass-lock`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
