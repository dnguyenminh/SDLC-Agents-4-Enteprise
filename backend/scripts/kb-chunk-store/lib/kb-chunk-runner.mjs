/**
 * Chunk migration CLI runner seam.
 *
 * A1 provides the fixed-mode entry point. A3 replaces the scaffold body with
 * the guarded PLAN/APPLY/VERIFY implementation; the public contract does not
 * change.
 */
export async function runChunkMigration(_context) {
  console.error('[kb-chunk] KB_CHUNK_CLI_NOT_READY: the guarded runner is not installed yet.');
  process.exitCode = 1;
}
