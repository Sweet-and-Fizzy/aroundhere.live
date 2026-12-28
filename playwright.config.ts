import { defineConfig, devices } from '@playwright/test'

// Browser tests for things unit tests can't see: accessibility, keyboard use,
// light and dark. They run against a built copy of the site.
const port = Number(process.env.BROWSER_TEST_PORT || 3939)

// CI downloads Playwright's own browser; on a developer's machine the tests use
// the Chrome that is already installed, so there is nothing extra to download.
const browser = process.env.CI ? {} : { channel: 'chrome' }

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    // The site adds a zone label to times for visitors outside the venue's time
    // zone, so the tests fix where the visitor is
    timezoneId: 'America/New_York',
  },
  projects: [
    { name: 'light', use: { ...devices['Desktop Chrome'], ...browser, colorScheme: 'light' } },
    { name: 'dark', use: { ...devices['Desktop Chrome'], ...browser, colorScheme: 'dark' } },
  ],
  webServer: {
    command: 'node .output/server/index.mjs',
    url: `http://127.0.0.1:${port}/styleguide`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
    env: {
      PORT: String(port),
      HOST: '127.0.0.1',
      SCRAPER_WORKER: 'off',
    },
  },
})
