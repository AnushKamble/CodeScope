import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  use: {
    baseURL: 'http://127.0.0.1:4173',
    headless: true,
    channel: process.env.CI ? undefined : 'chrome'
  },
  webServer: [
    {
      command: 'node e2e/test-server.js',
      port: 3001,
      reuseExistingServer: !process.env.CI
    },
    {
      command: 'pnpm preview --host 127.0.0.1 --port 4173',
      port: 4173,
      reuseExistingServer: !process.env.CI
    }
  ]
});
