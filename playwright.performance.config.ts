import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/performance',
  testMatch: '**/*.pw.ts',
  use: { baseURL: 'http://127.0.0.1:5181', headless: true },
  workers: 1,
  webServer: [
    {
      command: 'PORT=3104 node --import tsx tests/performance/server.ts',
      url: 'http://127.0.0.1:3104/api/health',
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command:
        'WIKIPATH_API_TARGET=http://127.0.0.1:3104 npm --workspace frontend run dev -- --port 5181 --strictPort',
      url: 'http://127.0.0.1:5181',
      reuseExistingServer: false,
      timeout: 30_000,
    },
  ],
});
