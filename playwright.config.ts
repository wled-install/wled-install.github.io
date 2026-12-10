import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';
import { basePath } from './src/shared/basePath';

// BASE_PATH is only set by `npm run e2e:base` (preview build under "/<repo>/", G-39)
const ORIGIN = 'http://localhost:4173';
const BASE = basePath(process.env.BASE_PATH);

// Always headless (AGENTS.md): no visible browser windows on the owner's machine.
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  reporter: [['list']],
  use: { baseURL: ORIGIN + BASE, headless: true, trace: 'retain-on-failure', locale: 'de-DE', timezoneId: 'Europe/Berlin' },
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.01 } },
  // screenshots differ per OS (fonts), so baselines live per platform. Linux baselines for CI come from
  // the "Screenshots" workflow on the CI runner image (npm run e2e:fetch-linux). Until they exist, CI
  // skips the visual comparison; E2E_UPDATE marks the workflow run that records them.
  ignoreSnapshots: !!process.env.CI && !process.env.E2E_UPDATE && !existsSync('tests/e2e/__screenshots__/linux'),
  snapshotPathTemplate: '{testDir}/__screenshots__/{platform}/{arg}-{projectName}{ext}',
  webServer: {
    command: 'npm run preview -- --port 4173 --strictPort',
    url: ORIGIN + BASE,
    reuseExistingServer: false,
    timeout: 60_000,
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'tablet', use: { ...devices['Desktop Chrome'], viewport: { width: 820, height: 1180 } } },
    { name: 'mobile', use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } } },
  ],
});
