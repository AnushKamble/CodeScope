import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['apps/**/*.test.{js,jsx}', 'packages/**/*.test.{js,jsx}'],
    exclude: ['**/node_modules/**', '**/dist/**', 'packages/fixtures/**']
  }
});
