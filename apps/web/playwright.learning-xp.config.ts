import { defineConfig } from "@playwright/test";
import base from "./playwright.guided-v2.config";

export default defineConfig({ ...base, testMatch: "guided-v2-diagnostic-xp.spec.ts",
  outputDir: "test-results/learning-xp/artifacts",
  reporter: [["list"], ["json", { outputFile: "test-results/learning-xp/playwright.json" }]],
  globalTeardown: "./tests/e2e/learning-xp-teardown.ts" });
