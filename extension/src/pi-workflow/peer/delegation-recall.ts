/**
 * SA4E-454 — the RECALL path: message a dead worker's STILL-ALIVE tab to
 * CONTINUE (reuse its context) instead of spawning a fresh one.
 *
 * Split out of delegation-spawn.ts (P0) to keep both files ≤200 lines and each
 * function ≤20 SLOC. Live lesson (session `01a28efb`): the recall died with
 * `recall failed: [object Object]` (the tab was closed on the first error AND a
 * plain-object PeerError was stringified), and the run was never reverted from
 * `running` → every scope hit `DUPLICATE_SCOPE` on the next round. This module
 * fixes all three: keep the tab, format ANY error, and always close the run.
 */
import { getAgentRuns, type AgentRun } from './agent-runs.js';
import { killWorkerRun, finishWorkerRun } from './agent-run-claim.js';
import { recordWorkerFiles } from './agent-run-files.js';
import { storeWorkerFindings } from './worker-findings-store.js';
import { verifiedFindingsCount } from './verified-findings-store.js';
import { emitReplyEnvelope } from './reply-envelope-emitter.js';
import { logger } from '../../logger.js';
import type { PeerBus } from './bus.js';
import type { ParallelWorkerResult } from './types.js';
import type { WorkerSpec, RoundContext } from './delegation-types.js';
import type { DelegationMode } from './delegation-spawn.js';

/**
 * SA4E-454 — re-attach the worker's STILL-ALIVE tab to a RETRY spec (not just a
 * recreate). A `fulfilled` worker whose report was thin (clean 0 / true GAP /
 * unstructured) keeps its tab + read files; retrying on the SAME tab reuses that
 * context instead of opening a fresh one (live `4da173fa`: the `(retry)` round
 * opened a NEW tab and lost everything the worker had read). The Verifier is
 * NEVER recalled here — a Checker must stay a fresh-context independent tab.
 */
export function withRecallIfAlive(retrySpec: WorkerSpec, res: ParallelWorkerResult, ctx: RoundContext): WorkerSpec {
  const tabId = res.tabId ?? res.workerId;
  if (!tabId || tabId === 'skipped') return retrySpec;
  if (ctx.isTabAlive && !ctx.isTabAlive(tabId)) return retrySpec;
  const registry = ctx.registry ?? getAgentRuns();
  const run = typeof registry.getByTab === 'function' ? registry.getByTab(tabId) : undefined;
  // A fulfilled worker's run is 'finished' (recallable while its tab lives); 'dead' recalls too.
  if (!run || (run.state !== 'finished' && run.state !== 'dead')) return retrySpec;
  return { ...retrySpec, recallTabId: tabId };
}

/**
 * SA4E-454 — the follow-up that RECALLS a dead worker into its own session.
 * The worker keeps its context (files read, analysis); it must NOT start over.
 */
function recallMessage(spec: WorkerSpec, priorError: string | undefined): string {
  const scope = spec.scope ? ` "${spec.scope}"` : '';
  const err = priorError ? ` It stopped because: ${priorError}.` : '';
  const preserved = '[RECALL — continue, do not start over]' + err +
    ' Your session and the files you already read are preserved; do NOT re-read them from scratch.';
  // SA4E-454: a `(retry)` recall (thin report — missing citations / GAP / unread
  // files, NOT a death) must RE-REPORT with a verifiable `FINDING: <file>:<line>`.
  if (spec.title && spec.title.includes('(retry)')) {
    return preserved + ` Your last report for scope${scope} was too thin to verify. Re-report ONLY ` +
      'verifiable findings as `FINDING: <file>:<line>` via submit_finding; if truly clean, submit `FINDINGS: 0` naming the files you verified.';
  }
  return preserved + ` Continue reviewing your scope${scope} and submit your verified findings with submit_finding.` +
    ' If your context was compacted, resume from Next Move.';
}

/** Map a blocking `bus.send` result onto the worker-result shape. */
function mapRecallResult(spec: WorkerSpec, tabId: string, result: { state?: string; reply?: string; error?: unknown }): ParallelWorkerResult {
  const base = {
    workerId: tabId, tabId, role: spec.role, title: spec.title, output: '', evidenceIds: [],
    ...(spec.scope ? { scope: spec.scope } : {}), attempt: spec.attempt ?? 1,
  };
  const state = result.state ?? 'failed';
  if (state === 'completed') return { ...base, status: 'fulfilled', output: result.reply ?? '' };
  if (state === 'running' || state === 'queued') return { ...base, status: 'running' };
  const err = result.error !== undefined
    ? (typeof result.error === 'object' ? JSON.stringify(result.error) : String(result.error))
    : `recalled worker ended: ${state}`;
  return { ...base, status: 'rejected', error: err };
}

/**
 * SA4E-454 P0 — format ANY thrown value into a readable message. A `PeerError`
 * can arrive as a PLAIN object (`{ code, message }`), so `String(err)` used to
 * print `[object Object]` and the real cause was lost. Never do that again.
 */
export function recallErrorText(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'object' && err && 'message' in err) return String((err as { message: unknown }).message);
  return JSON.stringify(err);
}

/** The rejected result of a failed recall (the run is closed by the caller). */
function rejectedRecall(spec: WorkerSpec, tabId: string, error: string): ParallelWorkerResult {
  return {
    workerId: tabId, tabId, role: spec.role, title: spec.title, status: 'rejected', output: '',
    error, evidenceIds: [], ...(spec.scope ? { scope: spec.scope } : {}), attempt: spec.attempt ?? 1,
  };
}

/**
 * SA4E-454 P0 — the tab-gone fallback: the user closed the worker's tab by
 * hand, so it is NOT in the PeerRegistry. Releasing the run (dead) frees the
 * scope instead of locking it with a `PEER_001` from `bus.send`.
 */
function recallTabGone(spec: WorkerSpec, tabId: string, run: AgentRun | undefined): ParallelWorkerResult {
  if (run) killWorkerRun(run.runId, 'the recalled worker tab is gone');
  return rejectedRecall(spec, tabId, 'recall failed: the worker tab no longer exists');
}

/**
 * Re-open a run for a recalled turn (a retry). Accepts BOTH a `finished` run
 * (a fulfilled worker retried for a thin report) AND a `dead` run (a recreate),
 * resetting it to `running` so a further death still counts.
 */
function reopenRecalledRun(run: AgentRun | undefined, spec: WorkerSpec): void {
  if (!run) return;
  getAgentRuns().update(run.runId, { state: 'running', endedAt: undefined, attempt: spec.attempt ?? run.attempt, error: undefined });
}

/**
 * SA4E-454 P0 — close the recalled run: finished FREES the scope (a report
 * landed), dead RELEASES it (the recall failed). Without this the run stayed
 * `running` forever and every later round hit `DUPLICATE_SCOPE`.
 */
function closeRecalledRun(run: AgentRun | undefined, mapped: ParallelWorkerResult): void {
  if (!run) return;
  if (mapped.status === 'fulfilled') finishWorkerRun(run.runId);
  else if (mapped.status === 'rejected') killWorkerRun(run.runId, mapped.error);
}

/**
 * Store a SUCCESSFUL recall's reply in the KB — the same bookkeeping a fresh
 * worker gets (`recordWorkerFiles` + `storeWorkerFindings`), so the resumed
 * tab's findings reach the coordinator's index. Fail-open: no workspace (or a
 * KB outage) must never crash the recall.
 */
async function storeRecalledFindings(
  callerTabId: string, bus: PeerBus, spec: WorkerSpec, tabId: string,
  run: AgentRun | undefined, mapped: ParallelWorkerResult, round: number,
): Promise<void> {
  if (mapped.status !== 'fulfilled' || !run) return;
  const wsRoot = bus.deps?.registry?.getEntry(tabId)?.workspaceRoot;
  if (!wsRoot) return;
  recordWorkerFiles(run.runId, tabId, wsRoot, mapped.output);
  const entry = await storeWorkerFindings(callerTabId, wsRoot, {
    round, isVerifier: spec.verifier === true, taskKbId: run.taskKbId ?? null,
    verifiedCount: verifiedFindingsCount(callerTabId, wsRoot, tabId),
  }, spec.role, spec.title, mapped.output, tabId);
  // SA4E-454: emit the envelope so the coordinator chat shows the green reply:#ID
  // card for the resumed tab (the same bookkeeping delegation-settle.ts does).
  await emitReplyEnvelope({
    bus, parentTabId: callerTabId, workerTabId: tabId, taskId: mapped.taskId ?? '',
    runId: run.runId, status: 'completed', entry, workspaceRoot: wsRoot, text: mapped.output,
  });
}

/**
 * SA4E-454 — a KB-write failure AFTER a successful recall must NOT flip it to
 * dead. The old code awaited `storeRecalledFindings` INSIDE the bus.send `try`,
 * so a KB error fell into the `catch` → `killWorkerRun`, turning a recovered
 * recall into `dead`. Isolated here: fail-open (logger.warn), result already set.
 */
async function storeFindingsSafely(
  callerTabId: string, bus: PeerBus, spec: WorkerSpec, tabId: string,
  run: AgentRun | undefined, mapped: ParallelWorkerResult, round: number,
): Promise<void> {
  try { await storeRecalledFindings(callerTabId, bus, spec, tabId, run, mapped, round); } catch (storeErr) {
    logger.warn('[Recall] findings store failed after a successful recall', { tabId, error: recallErrorText(storeErr) });
  }
}

/**
 * SA4E-454 — recall ONE dead worker via its still-alive tab. The run is re-opened
 * for the turn, then ALWAYS closed (finished/dead) so the scope is never locked.
 */
export async function recallWorker(
  callerTabId: string, bus: PeerBus, spec: WorkerSpec, mode: DelegationMode, round: number,
): Promise<ParallelWorkerResult> {
  const tabId = spec.recallTabId!;
  const run = getAgentRuns().getByTab(tabId);
  const priorError = run?.error; // read BEFORE reopenRecalledRun clears the run error
  // P0: only a CONFIRMED-absent registry entry means "tab gone"; an absent
  // `bus.deps` (test harness) must NOT masquerade as a closed tab.
  if (bus.deps?.registry && !bus.deps.registry.getEntry(tabId)) return recallTabGone(spec, tabId, run);
  reopenRecalledRun(run, spec);
  try {
    const result = await bus.send(callerTabId, tabId, recallMessage(spec, priorError), mode === 'async' ? 'async' : 'blocking', 'agent');
    const mapped = mapRecallResult(spec, tabId, result as { state?: string; reply?: string; error?: unknown });
    closeRecalledRun(run, mapped);
    await storeFindingsSafely(callerTabId, bus, spec, tabId, run, mapped, round);
    return mapped;
  } catch (err) {
    const errMsg = recallErrorText(err);
    if (run) killWorkerRun(run.runId, errMsg); // P0: release the scope (no DUPLICATE_SCOPE)
    return rejectedRecall(spec, tabId, `recall failed: ${errMsg}`);
  }
}