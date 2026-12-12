import { defineConfig } from 'vitest/config';

/**
 * The `TC-600` suite asserts a WALL-CLOCK latency budget (p95 < 5 ms, FSD §8).
 * A wall-clock budget is only meaningful on an otherwise-idle machine: when 23
 * other workers compete for the 24 vCPUs, the measured p95 inflates and the
 * budget is violated for reasons that have nothing to do with the code under
 * test.
 *
 * The budget itself is a REAL requirement and is NEVER relaxed here. Instead,
 * the perf file is moved into its OWN project that runs LAST
 * (`sequence.groupOrder = 1`), i.e. after the parallel `unit` project
 * (`groupOrder = 0`) has drained every worker — so the measurement happens on
 * an idle machine, exactly like it did when the whole suite ran serially.
 *
 * Vitest 4 semantics: "Projects with the same group order number will run
 * together, and groups are run from lowest to highest. If you don't set this
 * option, all projects run in parallel."
 */
const PERF_LATENCY_FILE = 'src/shared/__tests__/multi-worktree-path-resolver.test.ts';

/**
 * node:test files (KSA-154..157, parser suites): NOT vitest tests — vitest
 * cannot manage their lifecycle (vacuous pass on Windows, flaky node:test
 * runner race on Linux). Run via `node --test` separately (follow-up).
 */
const NODE_TEST_EXCLUDES = [
  'src/engine/graph/__tests__/graph-services.test.ts',
  'src/engine/parsers/languages/__tests__/apex-parser.test.ts',
  'src/engine/parsers/languages/__tests__/go-parser.test.ts',
  'src/engine/parsers/languages/__tests__/java-parser.test.ts',
  'src/engine/parsers/languages/__tests__/lwc-js-fields.test.ts',
  'src/engine/parsers/languages/__tests__/python-parser.test.ts',
  'src/engine/parsers/languages/__tests__/rust-parser.test.ts',
  'src/engine/indexer/__tests__/tree-sitter-pipeline.test.ts',
  'src/engine/parsers/languages/__tests__/salesforce-meta-parser.test.ts',
  'src/engine/parsers/languages/__tests__/salesforce-meta-parser.part2.test.ts',
];

/** Excludes shared by every project (E2E lives in its own serial config). */
const BASE_EXCLUDE = [
  'node_modules',
  'dist',
  'tests/e2e/**',
  ...NODE_TEST_EXCLUDES,
];

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    // Run test files in parallel: a single slow file no longer serializes the
    // whole suite.
    //
    // `pool: 'forks'` is REQUIRED (must NOT be 'threads'):
    // `backend/src/shared/__tests__/multi-worktree-path-resolver.test.ts`
    // calls `process.chdir()`, and `process.chdir()` is NOT supported in worker
    // threads => `pool: 'threads'` makes that test FAIL with
    // `TypeError: process.chdir() is not supported in workers`.
    // With `forks` + `isolate: true`, every test file runs in its own Node
    // process => `process.chdir()` and `process.env` mutations of one file
    // cannot affect any other file.
    //
    // The previous serial setting was STALE: `tests/e2e/**` is excluded from
    // this unit config and runs in `vitest.e2e.config.ts`, which intentionally
    // stays serial (`fileParallelism: false`) because all E2E files share one
    // server and one temporary DB created via globalSetup.
    //
    // `maxWorkers` is intentionally NOT set for the parallel project: Vitest
    // then auto-selects `availableParallelism() - 1`, which avoids
    // over-subscribing hosts with fewer CPUs (a hard-coded value would
    // over-subscribe elsewhere).
    fileParallelism: true,
    pool: 'forks',
    isolate: true,
    testTimeout: 30000,
    passWithNoTests: true,
    setupFiles: ['./tests/vitest.setup.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/types/**'],
    },
    projects: [
      {
        // `extends: true` => inherit every option from this root config.
        extends: true,
        test: {
          name: 'unit',
          include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
          // The perf file is EXCLUDED here — it runs in the `perf-latency`
          // project below, on an idle machine.
          exclude: [...BASE_EXCLUDE, PERF_LATENCY_FILE],
          sequence: { groupOrder: 0 },
        },
      },
      {
        // `extends: true` => inherit every option from this root config, then
        // override `include`/`exclude` so ONLY the perf file is collected.
        extends: true,
        test: {
          name: 'perf-latency',
          include: [PERF_LATENCY_FILE],
          exclude: BASE_EXCLUDE,
          // Serial + a single worker => the wall-clock measurement runs on an
          // idle machine, so the p95 < 5 ms budget is measured, not inferred.
          fileParallelism: false,
          maxWorkers: 1,
          sequence: { groupOrder: 1 },
        },
      },
    ],
  },
});
