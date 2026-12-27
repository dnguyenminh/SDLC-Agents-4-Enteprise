import { defineConfig } from 'vitest/config';
import { resolveSharedModelCache } from './tests/shared-model-cache.js';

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
 * Draw.io export tests spawn the REAL draw.io CLI — an Electron app with a
 * singleton lock. Under `isolate: true` every test file is its own process, so
 * a module-level queue cannot serialize across files: parallel workers spawned
 * drawio at the same time and crashed/timed out (random TC-03/TC-05/TC-07 +
 * per-tool-base-dir S1 failures). These files therefore run in their OWN
 * serial project AFTER the unit pool has drained (same reasoning as
 * perf-latency above: external-app integration tests need an idle machine).
 */
const HEAVY_INTEGRATION_FILES = [
  'tests/integration/drawio-export.test.ts',
  'tests/integration/mcp-drawio-dispatch.test.ts',
  'src/shared/__tests__/per-tool-base-dir.file-tools.test.ts',
  // Full MemoryModule + OrchestrationModule init per test (engine, FTS,
  // scheduler, TaskWorker) — far over the 10s default under parallel load.
  'tests/integration/sa4e-449-sync-code.it.test.ts',
  // SA4E-418 wall-clock budget (< 500ms @ 10k files) — must be measured on an
  // idle machine, same reasoning as the perf-latency project above.
  'src/engine/map/__tests__/repo-map-service.test.ts',
  // SA4E-467 I-7 runs the REAL exact scan under its production 10 s budget
  // (EXACT_SCAN_TIMEOUT_MS): 5.25 s measured alone, > 10 s under the parallel
  // pool (PG CPU shared with the other pgvector suites) — budget kept, run idle.
  'src/modules/memory/vector/__tests__/kb-ann-search.it.test.ts',
  // SA4E-478 real WebFetcher + in-process http server under a 2 s fetch budget:
  // 394 ms alone, TIMEOUT under the parallel pool (event-loop starvation).
  'src/modules/memory/ingest/web/__tests__/web-ingest.e2e.test.ts',
  // DEFECT-LIVE-07 full engine runtime on live PostgreSQL (runs only with TEST_PG_URL): 1.7 s alone and green
  // in the 83-file PG run, 60 s TIMEOUT inside the 1,100-file parallel pool (shared PG + CPU) — run idle.
  'src/engine/db/__tests__/engine-runtime-pg.it.test.ts',
];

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
    // 60s: several IT files boot the FULL engine stack (MemoryModule +
    // OrchestrationModule + IndexingEngine) per test — under parallel load on
    // a dev machine those inits exceed 30s without being broken (verified by
    // every one of them passing standalone). Real hangs still fail, just later.
    testTimeout: 60000,
    passWithNoTests: true,
    setupFiles: ['./tests/vitest.setup.ts'],
    // SA4E-459 C2: one shared ONNX model cache for every worker. Without it each
    // file's temp workspace had an empty cache and re-downloaded the 129 MB model
    // (the measured cause of the route/ONNX hook timeouts). globalSetup warms the
    // cache once in the main process so workers never race-download.
    env: { TRANSFORMERS_CACHE: resolveSharedModelCache() },
    globalSetup: ['./tests/vitest.global-setup.ts'],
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
          // The perf file + heavy drawio integration files are EXCLUDED here —
          // they run in their own serial projects below, on an idle machine.
          exclude: [...BASE_EXCLUDE, PERF_LATENCY_FILE, ...HEAVY_INTEGRATION_FILES],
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
      {
        // Real draw.io CLI (Electron) integration — serial, AFTER perf-latency,
        // so only ONE drawio process exists at any moment across the suite.
        extends: true,
        test: {
          name: 'heavy-integration',
          include: [...HEAVY_INTEGRATION_FILES],
          exclude: BASE_EXCLUDE,
          fileParallelism: false,
          maxWorkers: 1,
          sequence: { groupOrder: 2 },
        },
      },
    ],
  },
});
