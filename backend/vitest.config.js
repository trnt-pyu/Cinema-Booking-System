import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      include: ['src/**/*.js'],
      exclude: ['src/server.js'],
      reporter: ['text', 'json-summary'],
      thresholds: {
        statements: 60,
        lines: 60,
      },
    },
  },
});
