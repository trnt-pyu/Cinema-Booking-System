import { defineConfig, devices } from '@playwright/test';
import path from 'node:path';
const reportDir = process.env.D10_REPORT_DIR;
const origin = process.env.D10_FRONTEND_ORIGIN || 'http://localhost:55173';
if (!/^http:\/\/localhost:\d+$/.test(origin)) throw new Error('Only loopback QA origin allowed');

export default defineConfig({
  testDir: './tests',
  testIgnore: process.env.D10_QA_TOPOLOGY === 'restricted' ? [] : ['**/integrated/**'],
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [['./scripts/safe-reporter.mjs'], ...(!process.env.CI ? [['html', { open: 'never', ...(reportDir ? { outputFolder: path.join(reportDir, 'playwright-report') } : {}) }]] : [])],
  outputDir: reportDir ? path.join(reportDir, 'test-results') : 'test-results',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: origin,
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    // Auth tests use real sandbox OTP and cookies; do not record credentials.
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  projects: [{ name: 'chromium' }],
});
