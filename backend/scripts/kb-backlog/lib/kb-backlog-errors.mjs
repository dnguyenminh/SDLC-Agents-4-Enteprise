/**
 * kb-backlog-errors.mjs — the refusal plumbing of the `kb:backlog:*` scripts.
 *
 * SA4E-468 (TDD §8.3). A refusal is ALWAYS:
 *   - one machine-readable code (`KB_BACKLOG_*`),
 *   - one reason line on stderr,
 *   - exit code 2,
 *   - ZERO writes.
 */
import { buildBacklogHeader, BACKLOG_ERROR_CODES } from '../../../src/modules/memory/task-queue/backlog-cli-contract.ts';

/** A refusal — the CLI prints the reason and exits with the code. */
export class RefusalError extends Error {
  constructor(code, message, measured = {}) {
    super(message);
    this.code = code;
    this.measured = measured;
  }
}

/** Print the self-proving header — ALWAYS the first stdout line. */
export function printHeader(argv, env, mode) {
  console.log(buildBacklogHeader(argv, env, mode));
}

/** Is the code one of the stable `KB_BACKLOG_*` codes? */
function isBacklogCode(code) {
  return typeof code === 'string' && code.startsWith('KB_BACKLOG_');
}

/** Print one reason line on stderr and exit with the refusal code (2). */
export function refuse(err) {
  const code = isBacklogCode(err?.code) ? err.code : BACKLOG_ERROR_CODES.REFUSED;
  const original = err?.code && !isBacklogCode(err.code) ? ` (${err.code})` : '';
  console.error(`[kb-backlog] ${code}${original}: ${err?.message ?? 'refused'}`);
  process.exit(2);
}

/** Exit code 3 — the overflow fix is not deployed (TDD §8.2 step 1). */
export function refuseFixNotDeployed(reason) {
  console.error(`[kb-backlog] ${BACKLOG_ERROR_CODES.FIX_NOT_DEPLOYED}: ${reason}`);
  process.exit(3);
}
