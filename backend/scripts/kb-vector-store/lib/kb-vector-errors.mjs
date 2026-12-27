/**
 * kb-vector-errors.mjs — the refusal plumbing of the `kb:vector:*` scripts.
 *
 * SA4E-467 (TDD §4.8.2.1). A refusal is ALWAYS:
 *   - one machine-readable code (`KB_VECTOR_*`),
 *   - one reason line on stderr,
 *   - exit code 2,
 *   - ZERO writes.
 * SA4E-479: `RefusalError` / `compareSemver` live in src (shared with the admin console).
 */
import { buildHeader } from '../../../src/modules/memory/vector/cli-contract.ts';
export { RefusalError, compareSemver } from '../../../src/modules/memory/migrations/console/executors/vector/vector-errors.ts';
/** Print the self-proving header — ALWAYS the first stdout line. */
export function printHeader(argv, env, mode) {
  console.log(buildHeader(argv, env, mode));
}
/** Print one reason line on stderr and exit with the refusal code (2). */
export function refuse(err) {
  const code = err?.code ?? 'KB_VECTOR_REFUSED';
  console.error(`[kb-vector] ${code}: ${err?.message ?? 'refused'}`);
  process.exit(2);
}
