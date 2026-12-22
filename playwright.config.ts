import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  use: { baseURL: 'http://127.0.0.1:5179', headless: true },
  webServer: [
    {
      command: 'npm run dev:e2e:api',
      url: 'http://127.0.0.1:3103/api/health',
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: 'npm run dev:e2e:web',
      url: 'http://127.0.0.1:5179',
      reuseExistingServer: false,
      timeout: 30_000,
    },
  ],
});
