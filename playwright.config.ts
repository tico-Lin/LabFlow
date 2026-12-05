// SPDX-License-Identifier: GPL-3.0-or-later
import { defineConfig } from '@playwright/test';
import fs from 'node:fs';

const PREINSTALLED_HEADLESS_SHELL =
  '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell';
const hasPreinstalledBrowser = fs.existsSync(PREINSTALLED_HEADLESS_SHELL);

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 35_000,
  expect: {
    timeout: 10_000,
  },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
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
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
