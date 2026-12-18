/**
 * Fixed-mode resolution for `kb:chunk:migrate:*`.
 *
 * SA4E-460 / C2: every npm alias supplies exactly one mode flag. A missing or
 * conflicting mode is a zero-write refusal.
 */
import { RefusalError } from './kb-chunk-errors.mjs';

const MODES = new Map([
  ['--plan', 'PLAN'],
  ['--apply', 'APPLY'],
  ['--verify', 'VERIFY'],
]);

export function resolveChunkMode(argv = []) {
  const signals = argv.filter((arg) => MODES.has(arg));
  if (signals.length === 0) {
    throw new RefusalError(
      'KB_CHUNK_MODE_CONFLICT',
      'one mode is required: --plan, --apply, or --verify',
    );
  }
  if (signals.length > 1) {
    throw new RefusalError(
      'KB_CHUNK_MODE_CONFLICT',
      `conflicting modes: ${signals.join(', ')}`,
    );
  }
  return MODES.get(signals[0]);
}
