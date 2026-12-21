import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    fileParallelism: true,
    pool: 'forks',
    isolate: true,
    testTimeout: 30000,
    passWithNoTests: true,
    setupFiles: ['./tests/vitest.setup.ts'],
    include: ['test-simple.test.ts', 'src/modules/pega/__tests__/quality/PegaQuality.robustness.test.ts'],
  },
});