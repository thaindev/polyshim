import { configDefaults, defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    // e2e/ holds Playwright UI tests (pnpm test:e2e).
    exclude: [...configDefaults.exclude, "e2e/**"],
    coverage: { include: ["src/**"], exclude: ["**/*.test.*", "src/test/**"] },
    css: { modules: { classNameStrategy: "non-scoped" } },
  },
});
