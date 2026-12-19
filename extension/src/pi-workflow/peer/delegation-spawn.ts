/**
 * SA4E-445 — spawn ONE round of delegated workers.
 *
 * Extracted from auto-delegate.ts (fix #7) to keep that file inside the
 * 200-line budget. The spawn carries the OWNERSHIP SCOPE and the ATTEMPT
 * number — the spawn path refuses a second live owner of a scope.
 */
import { executeSpawnParallel } from './tab-tools.js';
import { prefetchWorkerScope, type PrefetchBridge } from './worker-scope-prefetch.js';
import { getAgentRuns } from './agent-runs.js';
import type { PeerBus } from './bus.js';
import type { ParallelWorkerResult } from './types.js';
import type { WorkerSpec } from './delegation-types.js';

/** Roles that should NOT exclude tests (QA roles review tests). */
const QA_ROLES = new Set(['qa-agent']);

/** The delegation mode (blocking rounds vs background). */
export type DelegationMode = 'blocking' | 'async';

/** The tab manager handle the spawn needs (visible worker tabs). */
export type SpawnTabManager = NonNullable<Parameters<typeof executeSpawnParallel>[3]>;

/** The Z2 pre-fetch dependencies (the workspace + the optional MCP bridge). */
export interface PrefetchDeps {
  workspaceRoot: string;
  bridge?: PrefetchBridge;
}

/**
 * SA4E-445 Z2 — pre-fetch the REAL files + module context of every spec.
 *
 * A Verifier is SKIPPED: it already owns the concrete `file:line` list from
 * round 1 and must not be distracted by a directory listing.
 *
 * JJ8: non-QA roles (sa-agent, security-agent, ta-agent) exclude __tests__
 * and *.test.* files by default; qa-agent includes them.
 */
async function enrichWithPrefetch(specs: WorkerSpec[], deps: PrefetchDeps): Promise<WorkerSpec[]> {
  return await Promise.all(specs.map(async (spec) => {
    // SA4E-454: a RECALLED worker already read its files — no scope re-fetch.
    if (spec.verifier === true || spec.recallTabId) return spec;
    const excludeTests = !QA_ROLES.has(spec.role);
    const block = await prefetchWorkerScope(deps.workspaceRoot, spec.scope, deps.bridge, 1800, { excludeTests });
    if (!block) return spec;
    return { ...spec, task: `${spec.task}\n\n${block}` };
  }));
}

/** Map one worker spec onto a spawn parameter (scope + attempt travel with it). */
function toSpawnWorker(spec: WorkerSpec, round: number): Record<string, unknown> {
  return {
    role: spec.role,
    // SA4E-445 v2.6: round is stored with the worker's KB findings.
    round,
    // SA4E-445 fix #7: the ownership scope + attempt travel with the spawn —
    // the spawn path refuses a second live owner of a scope.
    ...(spec.scope ? { scope: spec.scope } : {}),
    attempt: spec.attempt ?? 1,
    task: spec.task,
    title: spec.title,
    headless: false,
    // SA4E-445 v2.7: no per-worker timeout - workers finish their task.
    // SA4E-445 P2 (§11.9): review workers are READ-ONLY.
    readOnly: true,
    // SA4E-445: verifier workers get a lean host (no skeleton).
    ...(spec.verifier ? { isVerifier: true } : {}),
  };
}

/** The spawn parameters of one round. */
function buildSpawnParams(specs: WorkerSpec[], mode: DelegationMode, round: number): Record<string, unknown> {
  return {
    workers: specs.map((s) => toSpawnWorker(s, round)),
    joinStrategy: 'allSettled',
    ...(mode === 'async' ? { async: true } : {}),
    // SA4E-445 fix #7: the caller settles a late worker ITSELF (inside the
    // delegation budget) — the background collector is suppressed so the
    // findings are stored once and the coordinator gets one notice.
    ...(mode === 'async' ? {} : { collectLate: false }),
  };
}

/** The `details` of a spawn result: the results list OR an error envelope. */
interface SpawnResultDetails {
  results?: ParallelWorkerResult[];
  workers?: unknown[];
  error?: { details?: { results?: ParallelWorkerResult[] } };
}

/**
 * Read the worker results of a spawn result — DEFENSIVELY.
 *
 * SA4E-445 vòng 2 (BUG 2): `textResult()` wraps the payload in
 * `{ content, details }`, so the 'all' join strategy returns the results at
 * `details.error.details.results` (NOT at `details.results`). Reading only
 * `details.results` erased EVERY result ⇒ every scope looked 'dead'
 * ("DEAD (attempt 1): no result") although the workers had stopped well.
 */
function readSpawnResults(raw: { details?: SpawnResultDetails } | undefined): ParallelWorkerResult[] {
  return raw?.details?.results ?? raw?.details?.error?.details?.results ?? [];
}

/**
 * SA4E-454 — the follow-up that RECALLS a dead worker into its own session.
 * The worker keeps its context (files read, analysis); it must NOT start over.
 */
function recallMessage(spec: WorkerSpec, priorError: string | undefined): string {
  const scope = spec.scope ? ` "${spec.scope}"` : '';
  const err = priorError ? ` It stopped because: ${priorError}.` : '';
  return (
    '[RECALL — continue, do not start over]' + err +
    ' Your session and the files you already read are preserved; do NOT re-read them from scratch.' +
    ` Continue reviewing your scope${scope} and submit your verified findings with submit_finding.` +
    ' If your context was compacted, resume from Next Move.'
  );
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

/** SA4E-454 — recall one dead worker via its still-alive tab; the run is re-opened so a second death still counts. */
async function recallWorker(callerTabId: string, bus: PeerBus, spec: WorkerSpec, mode: DelegationMode): Promise<ParallelWorkerResult> {
  const tabId = spec.recallTabId!;
  const registry = getAgentRuns();
  const run = registry.getByTab(tabId);
  const priorError = run?.error;
  if (run) {
    registry.update(run.runId, { state: 'running', endedAt: undefined, attempt: spec.attempt ?? run.attempt, error: undefined });
  }
  try {
    const result = await bus.send(callerTabId, tabId, recallMessage(spec, priorError), mode === 'async' ? 'async' : 'blocking', 'agent');
    return mapRecallResult(spec, tabId, result as { state?: string; reply?: string; error?: unknown });
  } catch (err) {
    return {
      workerId: tabId, tabId, role: spec.role, title: spec.title, status: 'rejected', output: '',
      error: `recall failed: ${err instanceof Error ? err.message : String(err)}`, evidenceIds: [],
      ...(spec.scope ? { scope: spec.scope } : {}), attempt: spec.attempt ?? 1,
    };
  }
}

/** The FRESH-spawn half of a round (a new tab per spec, SA4E-445 Z2 pre-fetch upstream). */
async function spawnFreshWorkers(
  callerTabId: string, bus: PeerBus, newSpecs: WorkerSpec[], mode: DelegationMode,
  tabManager: SpawnTabManager, round: number, deadlineAt: number | undefined,
  onProgress?: (label: string) => void,
): Promise<ParallelWorkerResult[]> {
  const raw = (await executeSpawnParallel(
    callerTabId, bus, buildSpawnParams(newSpecs, mode, round), tabManager, undefined,
    // SA4E-454 m3 Bug #3: round + progress labels travel into the workers.
    { deadlineAt, round, onProgress },
  )) as { details?: SpawnResultDetails } | undefined;
  return readSpawnResults(raw);
}

/** Spawn ONE round of workers and collect their results (visible tabs). */
export async function spawnRound(
  callerTabId: string,
  bus: PeerBus,
  specs: WorkerSpec[],
  mode: DelegationMode,
  tabManager: SpawnTabManager,
  round = 1,
  deadlineAt?: number,
  prefetch?: PrefetchDeps,
  onProgress?: (label: string) => void,
): Promise<ParallelWorkerResult[]> {
  // SA4E-445 Z2: the HOST pre-fetches the scope before the worker starts.
  const enriched = prefetch ? await enrichWithPrefetch(specs, prefetch) : specs;
  // SA4E-454: split RECALL specs (reuse a live tab) from FRESH spawns.
  const recallSpecs = enriched.filter((s) => s.recallTabId);
  const newSpecs = enriched.filter((s) => !s.recallTabId);

  const results: ParallelWorkerResult[] = [];
  if (newSpecs.length > 0) {
    results.push(...await spawnFreshWorkers(callerTabId, bus, newSpecs, mode, tabManager, round, deadlineAt, onProgress));
  }
  for (const spec of recallSpecs) {
    onProgress?.(`♻️ Recall worker ${spec.recallTabId} — reuse its context (no re-read)…`);
    results.push(await recallWorker(callerTabId, bus, spec, mode));
  }
  return results;
}
