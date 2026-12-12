/**
 * SA4E-445 PHẦN 18 (`JJ32`) — the QUOTE-MATCHED gate of the round policy.
 *
 * WHY THIS EXISTS
 * A worker that submitted findings through `submit_finding` proved that the
 * QUOTE matched the real source on disk (`verifiedCount > 0`). That is NOT the
 * same as "the claim is true" — only a VERIFIER round may raise a scope to
 * VERIFIED. The old round policy decided the next round from the reply TEXT
 * only, so a worker whose final reply text was lost/empty (but whose findings
 * had quote-matched) was sent to a narrowed RETRY instead of a VERIFIER ⇒ the
 * quote-matched finding was never verified and the scope was reported as a GAP.
 *
 * This module holds the small, pure helpers the round policy shares:
 *   - `isQuoteMatchedScope` — is this spec's scope family already quote-matched?
 *   - `quoteMatchedScopeSet` — the set of such families for a live session.
 *   - `unwrapOutput`        — extract the reply text from a `wrapPeerReply`.
 */
import { scopeFamily, scopeStatus } from './worker-findings-status.js';
import { readWorkerFindingsIndex } from '../session-host/worker-findings-index.js';
import type { RoundContext, WorkerSpec } from './delegation-types.js';

/**
 * True when the spec's scope FAMILY already has quote-matched findings.
 *
 * THE KEY IS THE TITLE. The findings index stores the worker TITLE as the row
 * scope (`storeWorkerFindings` persists `meta.scope = res.title`, e.g.
 * `qa-agent → e2e/src`), and `quoteMatchedScopeSet` keys the set by that
 * title's family — so the lookup MUST use `spec.title` too: `spec.scope` is
 * the RAW ownership dir (`e2e/src`) and would never match.
 *
 * The title may carry a `(retry)`/`(recreate)`/`(verify)` suffix — the family
 * key is normalised with `scopeFamily()` before the lookup, so
 * `qa-agent → src/a (retry)` and `qa-agent → src/a` share one key.
 *
 * @param spec - The worker spec of the current round
 * @param ctx - The round context (carries `quoteMatchedScopes`)
 */
export function isQuoteMatchedScope(spec: WorkerSpec, ctx: RoundContext): boolean {
  const set = ctx.quoteMatchedScopes;
  if (!set || set.size === 0) return false;
  return set.has(scopeFamily(spec.title ?? spec.scope ?? ''));
}

/**
 * The scope FAMILY keys that already have QUOTE-MATCHED findings (JJ32).
 *
 * A row is quote-matched when `scopeStatus(row, index) === 'QUOTE-MATCHED'` —
 * i.e. `submit_finding` accepted a finding whose quote matched the source, and
 * no clean verifier has run yet. Keyed by `scopeFamily(row.scope)` so the
 * review, its retry and its verify share one entry.
 *
 * @param sessionId - The coordinator tab (owns the findings index)
 * @param workspaceRoot - The workspace of the session
 */
export function quoteMatchedScopeSet(sessionId: string, workspaceRoot: string): ReadonlySet<string> {
  const index = readWorkerFindingsIndex(sessionId, workspaceRoot);
  const out = new Set<string>();
  for (const row of index) {
    if (scopeStatus(row, index) === 'QUOTE-MATCHED') out.add(scopeFamily(row.scope));
  }
  return out;
}

/** Extract the reply text from a `wrapPeerReply` envelope (best-effort). */
export function unwrapOutput(output: string): string {
  const begin = '--- begin peer content ---';
  const end = '--- end peer content ---';
  const start = output.indexOf(begin);
  const stop = output.indexOf(end);
  if (start !== -1 && stop !== -1 && stop > start) {
    return output.slice(start + begin.length, stop).trim();
  }
  return output.trim();
}