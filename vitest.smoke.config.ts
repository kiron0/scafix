import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/smoke/**/*.test.ts'],
    fileParallelism: process.platform !== 'win32',
    hookTimeout: 120_000,
  },
});
