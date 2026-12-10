import { defineConfig, devices } from '@playwright/test'

// Browser checks for Mission Control and Client Desk. By default they start the production build on port 3100.
// Set PLAYWRIGHT_BASE_URL to check a running site instead (for example the live one), and the server is skipped.
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:3100'

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: { baseURL, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : { command: 'pnpm start --port 3100', url: baseURL, reuseExistingServer: true, timeout: 120_000 }
})
