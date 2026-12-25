// playwright.config.js — v19.3.0 (#14): whole flows in a real browser.
//
// `npm run test:e2e` starts Firebase's emulators, then this; this starts the dev server
// pointed at them (src/firebase.js, the third choice) and ends it with the run. How the
// tests are written is in tests/CLAUDE.md.
import { defineConfig } from "@playwright/test";
import process from "node:process";

// Not 5173: `npm run dev` may be open beside it, on DEV (`cacheDir`, vite.config.js). A second copy of the repo picks another.
const PORT = Number(process.env.E2E_PORT) || 5199;

export default defineConfig({
  testDir: "tests/e2e",
  outputDir: "test-results",
  // Each test has a database of its own (tests/e2e/rig.js), so they run side by side.
  fullyParallel: true,
  workers: process.env.CI ? 3 : 4,
  forbidOnly: !!process.env.CI,
  // No retries: a flow that passes the second time is a finding, not a pass.
  retries: 0,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  timeout: 45000,
  expect: { timeout: Number(process.env.E2E_WAIT) || 10000 },
  use: {
    baseURL: "http://localhost:" + PORT,
    browserName: "chromium",
    // The restaurant's tablet, in the restaurant's zone.
    viewport: { width: 998, height: 507 },
    hasTouch: true,
    locale: "en-GB",
    timezoneId: "Atlantic/Canary",
    actionTimeout: 10000,
    // No name but this machine's resolves: a request to anywhere else fails here.
    launchOptions: { args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"] },
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npx vite --port " + PORT + " --strictPort",
    url: "http://localhost:" + PORT,
    env: { VITE_FB_TARGET: "emulator" },
    reuseExistingServer: false,
  },
});
