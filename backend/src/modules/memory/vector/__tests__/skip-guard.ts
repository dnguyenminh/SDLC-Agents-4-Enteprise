/**
 * The explicit-skip guard of the SA4E-467 integration suites.
 *
 * U-20 (TDD §16): the shipped 467 suites ended a test with
 * `if (!fixture) return;` — the assertion never ran, but the suite reported
 * PASS ⇒ a missing fixture or an unreachable database looked like a green
 * run. The pattern is replaced by this guard: the test is SKIPPED WITH A
 * REASON (visible in the reporter) — never a silent pass.
 *
 * The release gate (`scripts/kb-vector-store/check-suite-467.mjs`) counts the
 * skipped tests and FAILS the suite when `skippedTests > 0` ⇒ a missing
 * fixture blocks the release instead of hiding in a green report.
 */
import type { TestContext } from 'vitest';

/** The reason recorded when no PostgreSQL target is reachable. */
export const NO_PG_REASON =
  'no PostgreSQL with pgvector is reachable — the UAT target is not configured '
  + '(SA4E-467 / U-20: the test is skipped, never silently passed)';

/** The reason recorded when the real corpus could not be built. */
export const NO_CORPUS_REASON =
  'the real ONNX corpus could not be built — the recall metric would be '
  + 'meaningless (SA4E-467 / U-20: the test is skipped, never silently passed)';

/**
 * Skip the current test with a reason when the dependency is missing.
 *
 * `ctx.skip()` throws the skip signal ⇒ the assertions below the guard never
 * run, and the reporter records the test as SKIPPED (with the reason).
 */
export function requireDependency<T>(
  ctx: TestContext,
  value: T | null | undefined,
  reason: string,
): T {
  if (!value) ctx.skip(reason);
  return value as T;
}
