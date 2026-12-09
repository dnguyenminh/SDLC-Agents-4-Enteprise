import { defineConfig } from "vitest/config";
import * as path from "path";

/**
 * SA4E-445 — the 6 suites that spawn REAL `git` (`execFileSync`) per test.
 *
 * Each `setup()` costs ~4 git spawns (`init`+`add`+`commit`+`worktree add`)
 * and WT-IT-15 (`commondir_mismatch`) adds `makeRepo` => ~7 spawns per test.
 * Standalone the file needs 651..726 ms, but inside the 23-worker pool those
 * spawns starve for CPU/disk and WT-IT-23 was measured at 8.874 s / WT-IT-04
 * at 8.797 s => the 5.000 ms timeout was crossed (gate #32).
 *
 * They therefore run in their OWN project, AFTER the parallel unit project
 * (`sequence.groupOrder = 1`), SERIALLY (`fileParallelism: false`,
 * `maxWorkers: 1`) — the same pattern as `backend/vitest.config.ts`
 * (`perf-latency`). The 5.000 ms timeout is NEVER relaxed.
 */
const GIT_HEAVY = [
  "src/__tests__/worktree-trust/worktree-verifier.test.ts",
  "src/__tests__/worktree-trust/worktree-security.test.ts",
  "src/__tests__/worktree-trust/worktree-units.test.ts",
  "src/__tests__/worktree-trust/worktree-missing-root.test.ts",
  "src/__tests__/base-dir-resolution.worktree.test.ts",
  "src/__tests__/backend-local-tools.worktree.test.ts",
];

/**
 * Excluded from EVERY project: the 3 E2E files that need a running backend
 * (they run via `npm run test:e2e` = `vitest.e2e.config.ts`).
 */
const BASE_EXCLUDE = [
  "src/__tests__/cross-process.e2e.test.ts",
  "src/__tests__/drawio-convert.e2e.test.ts",
  // Needs a running backend (cross-process) — runs via `npm run test:e2e`.
  "src/__tests__/live-content-proxy.e2e.test.ts",
];

export default defineConfig({
  resolve: {
    alias: {
      vscode: path.resolve(__dirname, "src/test/mocks/vscode.ts"),
      svelte: path.resolve(__dirname, "src/test/svelte-shim/runtime"),
      "svelte/compiler": path.resolve(__dirname, "src/test/svelte-shim/compiler"),
    },
  },
  test: {
    // The root `test` block declares NO `include`/`exclude` ON PURPOSE:
    // Vitest 4 MERGES the root include into EVERY project, so a root include
    // would make the `git-heavy` project collect the WHOLE suite (786 files,
    // measured) and the isolation would be lost. Each project declares its
    // own `include`/`exclude` below.
    globals: false,
    environment: "node",
    // Run test files in parallel: a single slow file no longer serializes the
    // whole suite (~13 min -> a fraction of that on a multi-core host).
    //
    // `pool: "forks"` is REQUIRED (must NOT be "threads"):
    // `extension/src/__tests__/design-gate-no-cwd-fallback.test.ts` calls
    // `process.chdir()`, and `process.chdir()` is NOT supported in worker
    // threads => `pool: "threads"` makes that test FAIL with
    // `TypeError: process.chdir() is not supported in workers`.
    // With `forks` + `isolate: true`, every test file runs in its own Node
    // process => `process.chdir()` and `process.env` mutations of one file
    // cannot affect any other file.
    //
    // The previous comment (serial runs to avoid E2E backend-process / port
    // contention) was STALE: the 3 E2E files (`cross-process.e2e.test.ts`,
    // `drawio-convert.e2e.test.ts`, `live-content-proxy.e2e.test.ts`) are
    // excluded from this unit config and run in `vitest.e2e.config.ts`, which
    // intentionally stays serial (`fileParallelism: false`).
    //
    // `maxWorkers` is intentionally NOT set for the parallel `unit` project:
    // Vitest then auto-selects `availableParallelism() - 1`, which avoids
    // over-subscribing hosts with fewer CPUs (a hard-coded value would
    // over-subscribe elsewhere). The `git-heavy` project overrides it with
    // `maxWorkers: 1` (see below).
    fileParallelism: true,
    pool: "forks",
    isolate: true,
    // E2E tests depend on a real backend process booting up; allow a couple of
    // retries to absorb backend startup races without masking real failures.
    retry: 2,
    // SA4E-356 N-7 coverage gate (STP §2.5 exit): PathResolver.ts >= 95%
    // lines/functions/branches/statements. `include` is scoped to the gated
    // modules ONLY so the thresholds never punish the pre-existing suite.
    // SA4E-358 adds OriginGate.ts to the same scoped gate (STP v1.1 §2.5 UT
    // exit: OriginGate.ts >= 95% — TDD §11.8 target, N-7-standard 4 metrics).
    // Requires @vitest/coverage-v8 (devDependency, pinned 4.1.8 == vitest).
    // Run: npm run test:coverage. The CI steps run --coverage only after the
    // gated module lands (356: C1 PathResolver / 358: C1 OriginGate), so this
    // config is inert until then. `perFile: true` keeps each gated module
    // individually >= 95% (a global aggregate would let a low file hide
    // behind a high one now that TWO files are gated; with a single file
    // global == per-file, so SA4E-356 semantics are unchanged).
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary"],
      reportsDirectory: "./coverage",
      include: ["src/services/PathResolver.ts", "src/services/OriginGate.ts"],
      thresholds: {
        lines: 95,
        functions: 95,
        branches: 95,
        statements: 95,
        perFile: true,
      },
    },
    // Two projects: the parallel `unit` pool (groupOrder 0) drains first,
    // then the serial `git-heavy` pool (groupOrder 1) runs on an idle
    // machine — the same shape as `backend/vitest.config.ts` (`perf-latency`).
    projects: [
      {
        // `extends: true` => inherit every option from this root config
        // (resolve.alias, pool, isolate, retry, coverage, ...).
        extends: true,
        test: {
          name: "unit",
          include: ["src/**/__tests__/**/*.test.ts"],
          // The 6 git-heavy files are EXCLUDED here — they run in the
          // `git-heavy` project below, serially, without worker contention.
          exclude: [...BASE_EXCLUDE, ...GIT_HEAVY],
          sequence: { groupOrder: 0 },
        },
      },
      {
        // `extends: true` => inherit every option from this root config, then
        // override the collection so ONLY the 6 git-heavy files are picked up.
        extends: true,
        test: {
          name: "git-heavy",
          include: GIT_HEAVY,
          exclude: BASE_EXCLUDE,
          // Serial + a single worker => the real `git` spawns are never
          // starved by the parallel unit pool (the gate #32 root cause).
          fileParallelism: false,
          maxWorkers: 1,
          sequence: { groupOrder: 1 },
        },
      },
    ],
  },
});
