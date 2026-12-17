import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    globals: false,
    testTimeout: 30000,
    hookTimeout: 30000,
    // Integration/socket tests share one test database: run files serially.
    fileParallelism: false,
    pool: 'forks',
    maxWorkers: 1,
    include: ['test/**/*.test.ts'],
    setupFiles: ['test/setup.ts'],
  },
});
