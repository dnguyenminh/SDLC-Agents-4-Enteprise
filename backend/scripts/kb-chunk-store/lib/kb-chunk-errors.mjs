/**
 * Refusal plumbing for the controlled chunk migration CLI.
 *
 * SA4E-460 / C2: a guard refusal always emits one machine-readable code,
 * writes nothing, and exits with code 2. A controlled failure (the gate ran
 * but the reconciliation failed) exits with code 1.
 * SA4E-479: the error classes live in src (shared with the admin console); this file keeps the exits.
 */
export { RefusalError, ChunkMigrationFailure } from '../../../src/modules/memory/migrations/console/executors/chunk/chunk-errors.ts';
/** A guard refusal — exit code 2, ZERO writes. */
export function refuse(error) {
  const code = error?.code ?? 'KB_CHUNK_REFUSED';
  const message = error?.message ?? 'The chunk migration was refused.';
  console.error(`[kb-chunk] ${code}: ${message}`);
  process.exit(2);
}
/** A controlled failure — exit code 1 (the gate ran, the reconciliation failed). */
export function fail(error) {
  const code = error?.code ?? 'KB_CHUNK_FAILED';
  const message = error?.message ?? 'The chunk migration failed.';
  console.error(`[kb-chunk] ${code}: ${message}`);
  process.exitCode = 1;
}
