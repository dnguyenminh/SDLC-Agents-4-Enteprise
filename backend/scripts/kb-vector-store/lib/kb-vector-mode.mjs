/**
 * kb-vector-mode.mjs — the mode resolution shared by every `kb:vector:*` script.
 *
 * SA4E-467 (TDD §4.8). The PURE resolution lives in
 * `backend/src/modules/memory/vector/cli-contract.ts` (unit-tested there);
 * this module only turns a conflict into a refusal.
 */
import { resolveMode } from '../../../src/modules/memory/vector/cli-contract.ts';
import { RefusalError } from './kb-vector-errors.mjs';

/** The mode resolution + the conflict refusal, shared by every script. */
export function resolveScriptMode(argv, env) {
  const resolution = resolveMode(argv, env);
  if (resolution.conflict) {
    throw new RefusalError('KB_VECTOR_MODE_CONFLICT', resolution.reason ?? 'mode conflict');
  }
  return resolution;
}
