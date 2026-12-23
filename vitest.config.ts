import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    globalSetup: './tests/utils/build-cli.ts',
    include: ['tests/**/*.test.ts'],
    exclude: ['tests/smoke/**/*.test.ts'],
    testTimeout: 10000,
  },
});
