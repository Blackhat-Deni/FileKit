import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  timeout: 90_000,
  expect: {
    timeout: 30_000,
  },
  fullyParallel: false,
  retries: 0,
  use: {
    baseURL: 'http://127.0.0.1:4399',
    acceptDownloads: true,
    viewport: { width: 1280, height: 800 },
  },
  webServer: {
    command: 'node tests/serve-dist.mjs',
    url: 'http://127.0.0.1:4399/',
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
