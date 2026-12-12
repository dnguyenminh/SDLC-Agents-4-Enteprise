// SA4E-445 / SA4E-451 — vitest config cho the SM root-cause probe.
// Chạy probe từ NGOÀI repo (file .mts trong documents/) mà vẫn dùng đúng alias
// `vscode` của extension (repo đã có sẵn mock ở src/test/mocks/vscode.ts).
import { defineConfig } from 'C:/projects/kiro/SDLC-Agents-4-Enterprise/node_modules/vitest/dist/config.js';
import * as path from 'path';

const REPO = 'C:/projects/kiro/SDLC-Agents-4-Enterprise';
const EXT = path.join(REPO, 'extension');

export default defineConfig({
  resolve: {
    alias: {
      vscode: path.resolve(EXT, 'src/test/mocks/vscode.ts'),
      svelte: path.resolve(EXT, 'src/test/svelte-shim/runtime'),
      'svelte/compiler': path.resolve(EXT, 'src/test/svelte-shim/compiler'),
    },
  },
  test: {
    root: EXT,
    include: [`${REPO.replace(/\\/g, '/')}/documents/SA4E-445/evidence/tier1/**/*.probe.test.ts`],
    globals: false,
    environment: 'node',
    fileParallelism: false,
    pool: 'forks',
    isolate: true,
  },
});
