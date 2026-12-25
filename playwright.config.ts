import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.e2e.ts',
  timeout: 30_000,
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:5173',
    headless: true,
  },
  webServer: [
    {
      command: 'bun run apps/api/src/index.ts',
      port: 3000,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: 'bun --filter @secure-cms/web dev',
      port: 5173,
      reuseExistingServer: !process.env.CI,
    },
  ],
});
