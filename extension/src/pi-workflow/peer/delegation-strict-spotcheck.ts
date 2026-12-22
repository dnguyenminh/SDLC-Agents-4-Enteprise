/**
 * SA4E-454 M2 — the STRICT-MODE SPOT CHECKER of a clean FINDINGS: 0.
 *
 * The H4 cousin (RFC §2.3): a worker reads a slice of a SENSITIVE scope and
 * declares `FINDINGS: 0` (the live `WaitForText.ts:21` case). In `strict`
 * verification mode only, up to TWO sensitive scopes per session get ONE
 * independent Checker — a retry spec whose brief carries the ORIGINAL review
 * task and NEVER the Doer's "clean" conclusion. `balanced`/`fast` keep the
 * existing behaviour byte-for-byte.
 */
import { getVerificationMode } from '../../config/harness-settings.js';
import { buildRetrySpec } from './delegation-specs.js';
import type { RoundContext, WorkerSpec } from './delegation-types.js';

/** A scope text that touches a risk area (await/timeout/catch/auth/token/exec/sql). */
const SENSITIVE_SCOPE_RE = /await|timeout|catch|auth|token|exec|sql/i;

/** The spot-check budget: at most TWO sensitive scopes per session. */
export const STRICT_SPOT_CHECK_LIMIT = 2;

/** The neutral directive of a spot-check brief (NO "clean" conclusion leaks in). */
const SPOT_CHECK_DIRECTIVE =
  'strict spot-check: independently re-verify this scope from the source. ' +
  'Verify WITHOUT assuming any previous conclusion; report every defect with a file:line citation.';

/** The scope keys already spot-checked this session (dies with the host). */
const spotCheckedScopes = new Map<string, Set<string>>();

/** True when the scope text names a risk area. */
export function isSensitiveScope(scope: string): boolean {
  return SENSITIVE_SCOPE_RE.test(scope ?? '');
}

/** The already-spot-checked scope keys of one session (fail-open). */
function sessionScopes(sessionId: string | undefined): Set<string> {
  const key = sessionId || '__global__';
  const set = spotCheckedScopes.get(key) ?? new Set<string>();
  spotCheckedScopes.set(key, set);
  return set;
}

/**
 * The independent Checker spec of ONE clean-zero sensitive scope, or
 * undefined when the mode is not `strict`, the scope is not sensitive, or
 * the TWO-spec budget is exhausted. The brief NEVER carries the Doer's body.
 */
export function strictSpotCheckSpec(
  scope: string, spec: WorkerSpec, round: number, ctx: RoundContext,
): WorkerSpec | undefined {
  if (getVerificationMode() !== 'strict') return undefined;
  if (!isSensitiveScope(scope)) return undefined;
  const seen = sessionScopes(ctx.sessionId);
  const key = (scope ?? spec.title).toLowerCase();
  if (seen.has(key) || seen.size >= STRICT_SPOT_CHECK_LIMIT) return undefined;
  seen.add(key);
  return buildRetrySpec(spec, SPOT_CHECK_DIRECTIVE, { attempt: Math.max((spec.attempt ?? 1) + 1, round) }, spec.accessMode);
}
