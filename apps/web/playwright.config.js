import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  use: {
    baseURL: 'http://127.0.0.1:4174',
    headless: true,
    channel: process.env.CI ? undefined : 'chrome'
  },
  webServer: [
    {
      command: 'node e2e/test-server.js',
      env: { PORT: '3101' },
      port: 3101,
      reuseExistingServer: false
    },
    {
      command: 'pnpm preview --host 127.0.0.1 --port 4174',
      env: { VITE_API_PROXY: 'http://127.0.0.1:3101' },
      port: 4174,
      reuseExistingServer: false
    }
  ]
});
