import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: false,
    environment: 'node',
    fileParallelism: true,
    pool: 'forks',
    isolate: true,
    testTimeout: 30000,
    passWithNoTests: true,
    // No setupFiles
    include: ['src/test-minimal.test.ts', 'src/zod-version-guard.test.ts'],
  },
});