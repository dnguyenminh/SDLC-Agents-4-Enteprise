/**
 * Fixed-mode resolution for `kb:chunk:migrate:*`.
 *
 * SA4E-460 / C2: every npm alias supplies exactly one mode flag. A missing or
 * conflicting mode is a zero-write refusal. The resolution itself lives in the
 * shared TS contract (`cli-contract.ts`) — this module is the thin adapter
 * that turns a conflict into a `RefusalError`.
 */
import { resolveMode } from '../../../src/modules/memory/migrations/chunk/cli-contract.ts';
import { RefusalError } from './kb-chunk-errors.mjs';

export function resolveChunkMode(argv = [], env = process.env) {
  const resolution = resolveMode(argv, env);
  if (resolution.conflict || !resolution.mode) {
    throw new RefusalError(
      'KB_CHUNK_MODE_CONFLICT',
      resolution.reason ?? 'one mode is required: --plan, --apply, or --verify',
    );
  }
  return resolution.mode;
}
