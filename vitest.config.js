import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['apps/**/*.test.{js,jsx}', 'packages/**/*.test.{js,jsx}'],
    exclude: ['**/*.integration.test.{js,jsx}', '**/node_modules/**', '**/dist/**', 'packages/fixtures/**']
  }
});
