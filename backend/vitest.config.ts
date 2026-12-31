import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: ['tests/**/*.test.{ts,js}'],
    globalSetup: ['tests/global-setup.ts'],
    // All files share one database.
    fileParallelism: false,
    testTimeout: 20_000,
    env: { LOG_SILENT: '1' },
  },
});
