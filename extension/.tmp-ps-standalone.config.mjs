import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/chat/engine/__tests__/ps-command-patterns.test.ts'],
    environment: 'node',
  },
});
