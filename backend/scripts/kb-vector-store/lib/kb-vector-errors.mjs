/**
 * kb-vector-errors.mjs — the refusal plumbing of the `kb:vector:*` scripts.
 *
 * SA4E-467 (TDD §4.8.2.1). A refusal is ALWAYS:
 *   - one machine-readable code (`KB_VECTOR_*`),
 *   - one reason line on stderr,
 *   - exit code 2,
 *   - ZERO writes.
 */
import { buildHeader } from '../../../src/modules/memory/vector/cli-contract.ts';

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
  console.log(buildHeader(argv, env, mode));
}

/** Print one reason line on stderr and exit with the refusal code (2). */
export function refuse(err) {
  const code = err?.code ?? 'KB_VECTOR_REFUSED';
  console.error(`[kb-vector] ${code}: ${err?.message ?? 'refused'}`);
  process.exit(2);
}

/** Compare two `major.minor.patch` strings; returns <0, 0, >0. */
export function compareSemver(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i += 1) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}
