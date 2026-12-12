import { defineConfig } from "vitest/config";
import * as path from "path";

/**
 * SA4E-445 — the ISOLATED vitest config of the Real-LLM E2E.
 *
 * It is SEPARATE from `vitest.config.ts` on purpose: the live E2E boots a
 * real agent session against LM Studio, takes minutes, and must NEVER be
 * picked up by the normal unit-test suite (nor the other way round).
 */
export default defineConfig({
  resolve: {
    alias: {
      vscode: path.resolve(__dirname, "src/test/mocks/vscode.ts"),
    },
  },
  test: {
    include: ["src/pi-workflow/live-e2e/**/*.test.ts"],
    globals: false,
    environment: "node",
    fileParallelism: false,
    testTimeout: 60 * 60 * 1000,
    hookTimeout: 60 * 60 * 1000,
    teardownTimeout: 60_000,
  },
});
