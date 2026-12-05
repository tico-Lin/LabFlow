// SPDX-License-Identifier: GPL-3.0-or-later
import { defineConfig } from '@playwright/test';
import fs from 'node:fs';

const PREINSTALLED_HEADLESS_SHELL =
  '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell';
const hasPreinstalledBrowser = fs.existsSync(PREINSTALLED_HEADLESS_SHELL);

export default defineConfig({
  testDir: './tests/e2e',
  timeout: process.env.CI ? 60_000 : 35_000,
  expect: {
    timeout: process.env.CI ? 15_000 : 10_000,
  },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:3000',
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: hasPreinstalledBrowser
      ? {
          executablePath: PREINSTALLED_HEADLESS_SHELL,
          args: ['--no-sandbox', '--disable-dev-shm-usage'],
        }
      : {
          args: ['--no-sandbox', '--disable-dev-shm-usage'],
        },
  },
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:3000/api/v1/health',
    reuseExistingServer: !process.env.CI,
    timeout: process.env.CI ? 120_000 : 60_000,
  },
});
