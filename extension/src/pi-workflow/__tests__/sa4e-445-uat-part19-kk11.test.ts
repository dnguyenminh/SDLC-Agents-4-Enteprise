/**
 * SA4E-445 PHẦN 19 — `KK11` — the PHẦN 18 unit tests are PORTABLE
 * (Windows / sandbox).
 *
 * MEASURED FAILURE (2026-12-03, Windows sandbox):
 *   - `sa4e-445-uat-part18-c-ingest.test.ts:14` — `path.join('/tmp', ...)`
 *     ⇒ `EPERM: mkdtemp '\tmp\...'` (3 tests FAIL);
 *   - `sa4e-445-uat-part18-c-recall.test.ts:13` — the same hardcode
 *     (3 tests FAIL);
 *   - `sa4e-445-uat-part18-fix-f-findings-ingest.test.ts:125` —
 *     `expect(Date.now() - t0).toBeLessThan(5)` measured 25-31 ms on
 *     Windows NTFS ⇒ `AssertionError: expected 6 to be less than 5`.
 *
 * THE FIX (blueprint PHẦN 19, `KK11`):
 *   1. `path.join(os.tmpdir(), ...)` (the portable root) + an `if (ws)` guard
 *      in `afterEach` (a failed `beforeEach` must not throw over the failure);
 *   2. `performance.now()` (the monotonic clock) with a sane budget for a
 *      DISK-ONLY check — `< 250ms` is still ~80x faster than the LLM
 *      verifier (~20s) and does not flake on a loaded sandbox.
 *
 * The assertions are NOT weakened: the disk check must still answer
 * `verified === false` for a citation that does not exist on disk.
 */
import { describe, it, expect, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { verifyFinding } from '../peer/finding-verify.js';

/** The 3 PHẦN 18 test files that KK11 made portable. */
const KK11_FILES = [
  'sa4e-445-uat-part18-c-ingest.test.ts',
  'sa4e-445-uat-part18-c-recall.test.ts',
  'sa4e-445-uat-part18-fix-f-findings-ingest.test.ts',
];

/** The 2 files that carry the disk-check timing assertion. */
const TIMING_FILES = [
  'sa4e-445-uat-part18-c-ingest.test.ts',
  'sa4e-445-uat-part18-fix-f-findings-ingest.test.ts',
];

/** The source of ONE PHẦN 18 test file (relative to the extension root). */
function sourceOf(file: string): string {
  return fs.readFileSync(path.join(process.cwd(), 'src', 'pi-workflow', '__tests__', file), 'utf8');
}

describe('SA4E-445 PHẦN 19 — KK11 — the PHẦN 18 tests are portable (Windows/sandbox)', () => {
  it('no PHẦN 18 test file hardcodes the POSIX temp root any more (os.tmpdir() is portable)', () => {
    for (const file of KK11_FILES) {
      const src = sourceOf(file);
      expect(src, file).not.toContain("path.join('/tmp'");
      expect(src, file).not.toMatch(/mkdtempSync\(path\.join\('\/tmp'/);
      expect(src, file).toContain('os.tmpdir()');
    }
  });

  it('every afterEach is guarded (a failed beforeEach never throws over the failure)', () => {
    for (const file of KK11_FILES) {
      expect(sourceOf(file), file).toMatch(/if \(ws\) fs\.rmSync/);
    }
  });

  it('the disk-check timing assertion uses the monotonic clock + a sane threshold', () => {
    for (const file of TIMING_FILES) {
      const src = sourceOf(file);
      expect(src, file).toContain('performance.now()');
      expect(src, file).not.toContain('Date.now() - t0');
      expect(src, file).not.toContain('Date.now() - start');
      expect(src, file).toMatch(/toBeLessThan\(250\)/);
    }
  });

  it('MEASURED: the deterministic disk check stays under 250ms and flags the ghost citation', () => {
    const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-kk11-'));
    try {
      const t0 = performance.now();
      const result = verifyFinding('FINDINGS: 1\n- Found: ghost/none.ts:10 — hallucinated', ws);
      const elapsed = performance.now() - t0;
      expect(elapsed).toBeLessThan(250);
      expect(result.verified).toBe(false);
    } finally {
      fs.rmSync(ws, { recursive: true, force: true });
    }
  });
});
