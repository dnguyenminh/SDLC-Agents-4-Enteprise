#!/usr/bin/env node
/**
 * check-suite-467.mjs — the NO-SILENT-SKIP gate of the SA4E-467 suite.
 *
 * U-20 (TDD §16): the shipped 467 suites ended a test with
 * `if (!fixture) return;` — the assertions never ran, but the suite reported
 * PASS. The guards are now explicit skips WITH A REASON, and this gate
 * counts them:
 *
 *   - `skippedTests`  — the tests that were skipped (a missing fixture, an
 *                       unreachable database, an unbuildable corpus)
 *   - `executedTests` — the tests that really ran (passed + failed)
 *
 * The gate FAILS (exit ≠ 0) when `skippedTests > 0` — a skipped assertion is
 * never a green run. The report is written to
 * `documents/SA4E-467/evidence/kb-vector-suite-467.report.json`.
 *
 * Usage: node backend/scripts/kb-vector-store/check-suite-467.mjs
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveEvidenceDir } from './lib/kb-vector-evidence.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_ROOT = path.resolve(HERE, '..', '..');
const REPO_ROOT = path.resolve(BACKEND_ROOT, '..');

/** The 467 suites (relative to the backend root). */
const SUITES = [
  'src/modules/memory/vector/__tests__/ann-plan-evidence.test.ts',
  'src/modules/memory/vector/__tests__/benchmark-plan.test.ts',
  'src/modules/memory/vector/__tests__/benchmark-protocol.test.ts',
  'src/modules/memory/vector/__tests__/benchmark-recall.test.ts',
  'src/modules/memory/vector/__tests__/bytea-to-vector.test.ts',
  'src/modules/memory/vector/__tests__/cli-mode.test.ts',
  'src/modules/memory/vector/__tests__/drain-scope.test.ts',
  'src/modules/memory/vector/__tests__/drain-stale-text-lifecycle.test.ts',
  'src/modules/memory/vector/__tests__/drain-stale-text.test.ts',
  'src/modules/memory/vector/__tests__/kb-ann-search.it.test.ts',
  'src/modules/memory/vector/__tests__/kb-vector-model-space-paths.it.test.ts',
  'src/modules/memory/vector/__tests__/kb-vector-write-guards.it.test.ts',
  'src/modules/memory/vector/__tests__/migration-008.test.ts',
  'src/modules/memory/vector/__tests__/model-space-guard.test.ts',
  'src/modules/memory/vector/__tests__/provenance.test.ts',
  'src/modules/memory/vector/__tests__/vector-drain.test.ts',
  'src/modules/memory/vector/__tests__/vector-migrate.it.test.ts',
  'src/modules/memory/vector/__tests__/vector-search.test.ts',
  'src/modules/memory/vector/__tests__/vector-store.test.ts',
  'src/modules/memory/vector/__tests__/vector-writer.test.ts',
  'src/modules/memory/vector/__tests__/verify-checks.test.ts',
  'src/modules/memory/vector/__tests__/verify-sampling.test.ts',
  'src/modules/memory/vector/__tests__/verify-v6prime.test.ts',
  'src/modules/memory/vector/__tests__/verify-v7-reader.test.ts',
  'src/server/routes/__tests__/kb-vector-stats.test.ts',
  'tests/integration/sa4e-467-kb-vector-auth.it.test.ts',
  'tests/integration/sa4e-467-kb-vector-uat.it.test.ts',
  'tests/integration/sa4e-467-kb-vector.it.test.ts',
];

/** Run the suite and return the vitest JSON report. */
function runSuite() {
  const outFile = path.join(os.tmpdir(), `sa4e-467-suite-${process.pid}.json`);
  const vitestBin = path.join(REPO_ROOT, 'node_modules', 'vitest', 'vitest.mjs');
  const missing = SUITES.filter((f) => !fs.existsSync(path.join(BACKEND_ROOT, f)));
  if (missing.length > 0) {
    console.error(`KB_VECTOR_SUITE_467_FILES_MISSING: ${missing.join(', ')}`);
    process.exit(2);
  }
  const run = spawnSync(process.execPath, [
    vitestBin, 'run', ...SUITES, '--reporter=json', `--outputFile=${outFile}`,
  ], { cwd: BACKEND_ROOT, stdio: 'inherit' });
  if (!fs.existsSync(outFile)) {
    console.error('KB_VECTOR_SUITE_467_NO_REPORT: the vitest JSON report was not written');
    process.exit(2);
  }
  const report = JSON.parse(fs.readFileSync(outFile, 'utf8'));
  fs.rmSync(outFile, { force: true });
  return { report, exitCode: run.status ?? 1 };
}

/** The per-file breakdown of the report (the file names only — the report stays small). */
function perFile(report) {
  return (report.testResults ?? []).map((file) => {
    const assertions = file.assertionResults ?? [];
    const count = (status) => assertions.filter((a) => a.status === status).length;
    return {
      file: path.relative(REPO_ROOT, file.name).replace(/\\/g, '/'),
      passed: count('passed'),
      failed: count('failed'),
      skipped: count('pending') + count('skipped') + count('todo'),
      skippedTests: assertions
        .filter((a) => ['pending', 'skipped', 'todo'].includes(a.status))
        .map((a) => ({ name: a.fullName, status: a.status })),
    };
  });
}

const { report, exitCode } = runSuite();
const skippedTests = Number(report.numPendingTests ?? 0)
  + Number(report.numTodoTests ?? 0);
const failedTests = Number(report.numFailedTests ?? 0);
const executedTests = Number(report.numPassedTests ?? 0) + failedTests;
const files = perFile(report);

const artefact = {
  gate: 'SA4E-467 no-silent-skip (U-20 / TDD §16)',
  measuredAt: new Date().toISOString(),
  suites: SUITES.length,
  skippedTests,
  executedTests,
  passedTests: Number(report.numPassedTests ?? 0),
  failedTests,
  totalTests: Number(report.numTotalTests ?? 0),
  files,
  passed: skippedTests === 0 && failedTests === 0 && exitCode === 0,
};
const target = path.join(resolveEvidenceDir(), 'kb-vector-suite-467.report.json');
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, `${JSON.stringify(artefact, null, 2)}\n`, 'utf8');

console.log(JSON.stringify({
  skippedTests: artefact.skippedTests,
  executedTests: artefact.executedTests,
  failedTests: artefact.failedTests,
  passed: artefact.passed,
  report: target,
}, null, 2));

if (skippedTests > 0) {
  console.error(`KB_VECTOR_SUITE_467_SKIPPED_TESTS: ${skippedTests} — a skipped assertion is never a green run`);
}
if (failedTests > 0) {
  console.error(`KB_VECTOR_SUITE_467_FAILED_TESTS: ${failedTests}`);
}
process.exit(artefact.passed ? 0 : 1);
