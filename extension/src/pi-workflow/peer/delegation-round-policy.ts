/**
 * SA4E-445 fix #7 — the ROUND POLICY: what happens to each worker result.
 *
 * UAT 2026-11-27 (1 request → 10 workers → 3h51′ → 0 bug confirmed): the
 * round-advance tested `res.status !== 'fulfilled'`, so a STILL-RUNNING worker
 * (the blocking wait expired, the child keeps working) looked like a failure
 * and the SAME scope was spawned again — twice, in parallel with the original.
 *
 * The policy:
 *   running  → NEVER re-spawned — the child is alive (its result is collected);
 *   skipped  → NEVER re-spawned — the scope is owned by another live agent;
 *   rejected → the agent DIED → recreated ONCE (the death budget stops the loop);
 *   fulfilled + findings → a verifier (verification is DELEGATED);
 *   fulfilled + no findings → one narrowed retry (the scope stays a GAP).
 *
 * JJ27 fix:
 *   - Clean `FINDINGS: 0` with ≥1 verified file read must NOT get the `FAILED` label
 *   - If scope exhausted (coveredFiles ⊇ realFilesInScope) → NO retry
 *   - If files remain unread → retry with neutral `UNREAD FILES REMAINING` label
 *   - True GAP (no verified reads, unstructured, 0 valid files) → `gapRetrySpec` with `PREVIOUS ATTEMPT FAILED`
 *
 * `nextSpecFor` is delegated to `delegation-next-spec.ts`.
 */
import { classifyWorkerResult, nextSpecFor } from './delegation-next-spec.js';

export { classifyWorkerResult };
import { getAgentRuns, type AgentRunRegistry } from './agent-runs.js';
import { mayRecreate } from './scope-ownership.js';
import { buildRetrySpec, buildVerifierSpec } from './delegation-specs.js';
import { isQuoteMatchedScope } from './delegation-quote-matched.js';
import { verifiedReadFilesWithRanges } from './worker-read-coverage.js';
import { MAX_DELEGATION_ROUNDS, MAX_CONSECUTIVE_DEATHS_PER_SCOPE, MAX_TRANSIENT_DEATHS_PER_SCOPE } from './constants.js';
import { isTransientText } from './peer-transient-policy.js';
import type {
  DelegationRound,
  RoundContext,
  WorkerOutcome,
  WorkerSpec,
} from './delegation-types.js';
import type { ParallelWorkerResult } from './types.js';

/** Q4/P5: fetch verified read line ranges from the dead worker's ledger. */
function fetchVerifiedRanges(res: ParallelWorkerResult, ctx: RoundContext) {
  if (!res.workerId || !ctx.workspaceRoot) return undefined;
  const ranges = verifiedReadFilesWithRanges(res.workerId, ctx.workspaceRoot);
  if (ranges.length === 0) return undefined;
  return ranges.map((r) => ({ path: r.path, ranges: r.ranges }));
}

/**
 * SA4E-454 — can a dead worker's tab be RECALLED instead of recreated?
 *
 * The tab survives `markDead` (the registry marks the run dead; the session and
 * its context stay alive), so the worker can be re-messaged to CONTINUE —
 * reusing the files it already read and the analysis it already did. A
 * CANCELLED run means the user closed the tab → not recallable. A full context
 * is NOT a blocker: the worker's `compactAndResume` compacts and continues.
 *
 * SA4E-454 P0: when an `isTabAlive` checker is supplied, a tab the user CLOSED
 * by hand (gone from the PeerRegistry) is also NOT recallable — the caller falls
 * back to `recreateFallbackSpec` (a fresh tab) instead of recalling a dead id.
 */
function isTabRecallable(
  registry: AgentRunRegistry, tabId: string | undefined, isTabAlive?: (tabId: string) => boolean,
): boolean {
  if (!tabId || tabId === 'skipped') return false;
  // Defensive: the registry is injected (ctx.registry) and some tests pass a
  // partial mock without getByTab — treat "no lookup" as "not recallable".
  if (typeof registry.getByTab !== 'function') return false;
  const run = registry.getByTab(tabId);
  if (run === undefined || run.state !== 'dead') return false;
  // SA4E-454 P0: the tab must STILL be registered in the PeerRegistry — a
  // user-closed tab is gone, so recalling it would hit PEER_001 and lock the
  // scope. Fall back to a fresh recreate instead. (No checker = legacy
  // run-state-only behaviour, kept for the existing unit tests.)
  if (isTabAlive && !isTabAlive(tabId)) return false;
  return true;
}

/**
 * SA4E-445 fix #7 — recreate spec for a DEAD worker (bounded by the death budget).
 *
 * SA4E-454: PREFER RECALL — when the dead worker's tab is still alive, message
 * THAT tab to continue (reusing its context) instead of spawning a fresh one.
 * A recreate is the FALLBACK (tab gone/cancelled). Both count against the same
 * death budget, so the loop is still bounded: "death is rare, continuous death
 * is not acceptable".
 *
 * Q4/P5: include verified read line ranges from the ledger in the retry brief
 * to satisfy AC#3 (exactly 3 items with line ranges, no duplicates).
 */
/** The recreate FALLBACK: a fresh tab carrying the covered-files brief (Q4/P5). */
function recreateFallbackSpec(
  spec: WorkerSpec, res: ParallelWorkerResult, ctx: RoundContext,
  registry: AgentRunRegistry, scope: string,
): WorkerSpec {
  return buildRetrySpec(spec, res.error ?? 'worker failed', {
    filesCovered: registry.filesForScope(scope),
    verifiedReadRanges: fetchVerifiedRanges(res, ctx),
    death: true,
    attempt: (spec.attempt ?? 1) + 1,
  }, spec.accessMode);
}

function recreateSpec(
  spec: WorkerSpec,
  res: ParallelWorkerResult,
  ctx: RoundContext,
): WorkerSpec | undefined {
  const scope = spec.scope ?? spec.title;
  const registry = ctx.registry ?? getAgentRuns();
  // SA4E-454 dot 8.7.17: a TRANSIENT death gets the larger follow budget.
  const transientDeath = isTransientText(res.error ?? '');
  const maxDeaths = ctx.maxDeathsPerScope
    ?? (transientDeath ? MAX_TRANSIENT_DEATHS_PER_SCOPE : MAX_CONSECUTIVE_DEATHS_PER_SCOPE);
  if (!mayRecreate(registry, scope, maxDeaths)) return undefined;

  // SA4E-454: RECALL the dead worker's live tab — reuse its context (token saving).
  const tabId = res.tabId ?? res.workerId;
  if (isTabRecallable(registry, tabId, ctx.isTabAlive)) {
    return { ...spec, recallTabId: tabId, attempt: (spec.attempt ?? 1) + 1 };
  }
  // Fallback: recreate with a FRESH tab (the old tab is gone or was cancelled).
  return recreateFallbackSpec(spec, res, ctx, registry, scope);
}

/** SA4E-445 PHẦN 16 (`II4`) — the status of a worker that never ran. */
function skippedStatus(spec: WorkerSpec, reason: string): string {
  if (spec.verifier) return `UNVERIFIED — ${reason} (the findings exist; nobody verified them)`;
  return `GAP — ${reason} (the scope was not reviewed in time)`;
}

/**
 * SA4E-445 fix #7 — a round whose workers were NOT spawned (the delegation
 * budget ran out). The scopes are reported as GAP — never silently dropped.
 */
export function gapRound(round: number, specs: readonly WorkerSpec[], reason: string): DelegationRound {
  return {
    round,
    specs: [...specs],
    results: specs.map((spec) => ({
      workerId: 'skipped',
      role: spec.role,
      title: spec.title,
      status: 'skipped',
      output: '',
      error: skippedStatus(spec, reason),
      evidenceIds: [],
      ...(spec.scope ? { scope: spec.scope } : {}),
      attempt: spec.attempt ?? 1,
    })),
  };
}

/** Compute the next spec for ONE result (extracted to keep nextRoundSpecs ≤20 lines). */
function nextSpecForResult(
  spec: WorkerSpec,
  res: ParallelWorkerResult,
  roundNo: number,
  ctx: RoundContext,
): WorkerSpec | undefined {
  const classification = classifyWorkerResult(res);
  switch (classification) {
    case 'running':
    case 'skipped':
      return undefined; // Never re-spawn live/owned scopes
    case 'dead':
      return recreateSpec(spec, res, ctx); // Recreate once (death budget)
    case 'ok':
      return nextSpecFor(spec, res, roundNo, ctx); // JJ27+JJ32 logic
  }
}

/** Specs for the NEXT round (see the module header for the full policy). */
export function nextRoundSpecs(round: DelegationRound, ctx: RoundContext = {}): WorkerSpec[] {
  if (round.round >= MAX_DELEGATION_ROUNDS) return [];
  const next: WorkerSpec[] = [];
  for (let i = 0; i < round.specs.length; i++) {
    const spec = round.specs[i]!;
    const res = round.results[i];
    if (!res) continue;
    const nextSpec = nextSpecForResult(spec, res, round.round, ctx);
    if (nextSpec) next.push(nextSpec);
  }
  // v2.7 (user decision): no per-round worker cap — every retry/verifier runs.
  return next;
}