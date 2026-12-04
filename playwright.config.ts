import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

const systemChromium = process.env.PLAYWRIGHT_CHROMIUM_PATH ?? (process.env.CI ? "" : "/usr/bin/chromium");
const executablePath = systemChromium && existsSync(systemChromium) ? systemChromium : undefined;

export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.pw.ts",
  outputDir: "test-results/playwright",
  snapshotPathTemplate: "docs/design/screens/{arg}{ext}",
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  reporter: process.env.CI ? "list" : [["list"]],
  timeout: 60_000,
  expect: {
    toHaveScreenshot: { maxDiffPixelRatio: 0.01, animations: "disabled", caret: "hide" },
  },
  use: {
    ...devices["Desktop Chrome"],
    baseURL: "http://127.0.0.1:1420",
    colorScheme: "dark",
    deviceScaleFactor: 1,
    launchOptions: executablePath ? { executablePath } : {},
  },
  projects: [
    { name: "screenshots", metadata: { mode: "screenshots" } },
    { name: "visual", metadata: { mode: "visual" } },
  ],
  webServer: {
    command: "npm run dev",
    url: "http://127.0.0.1:1420",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
