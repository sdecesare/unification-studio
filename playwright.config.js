"use strict";

// Browser tests. They open app/index.html straight from disk, the way the
// README says the app can be used, so no server is needed.
const {defineConfig, devices} = require("@playwright/test");

module.exports = defineConfig({
  testDir: "tests/browser",
  testMatch: "*.spec.js",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {trace: "retain-on-failure"},
  projects: [{name: "chromium", use: {...devices["Desktop Chrome"]}}]
});
