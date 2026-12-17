import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['apps/**/*.integration.test.js', 'packages/**/*.integration.test.js'],
    exclude: ['**/node_modules/**', '**/dist/**']
  }
});
