/**
 * SA4E-445 — spawn ONE round of delegated workers.
 *
 * Extracted from auto-delegate.ts (fix #7) to keep that file inside the
 * 200-line budget. The spawn carries the OWNERSHIP SCOPE and the ATTEMPT
 * number — the spawn path refuses a second live owner of a scope.
 */
import { executeSpawnParallel } from './tab-tools.js';
import { prefetchWorkerScope, type PrefetchBridge } from './worker-scope-prefetch.js';
import { recallWorker } from './delegation-recall.js';
import type { PeerBus } from './bus.js';
import type { ParallelWorkerResult } from './types.js';
import type { WorkerSpec } from './delegation-types.js';
import { handleScopeMismatchReroute } from './scope-mismatch-feedback.js';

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
  // SA4E-445 fix #5: when coordinator is in read-only mode, workers inherit readOnly: true
  const readOnly = spec.accessMode === 'read-only';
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
    // SA4E-445 fix #5: inherit readOnly from coordinator's accessMode
    readOnly,
    // SA4E-445: verifier workers get a lean host (no skeleton).
    ...(spec.verifier ? { isVerifier: true } : {}),
    // SA4E-454 Part 1: pass accessMode to worker session host for tool allowlist
    ...(spec.accessMode ? { accessMode: spec.accessMode } : {}),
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

/**
 * The placeholder of a spec whose worker NEVER produced a result (a spawn
 * preflight refusal, e.g. an empty task). Seeding `results` with one per spec
 * keeps the array DENSE — a `new Array(n)` hole would be densified into
 * `undefined` by `settleRunningWorkers`'s `Promise.all` and crash the round
 * policy. 'skipped' → the round policy does NOT retry it (the old empty-results
 * behaviour); a real result simply overwrites the placeholder.
 */
function unspawnedResult(spec: WorkerSpec): ParallelWorkerResult {
  return {
    workerId: 'unspawned', role: spec.role, title: spec.title, status: 'skipped',
    output: '', error: 'the worker did not run (spawn refused)', evidenceIds: [],
    ...(spec.scope ? { scope: spec.scope } : {}), attempt: spec.attempt ?? 1,
  };
}

/**
 * Spawn ONE round of workers and collect their results (visible tabs).
 *
 * SA4E-454 P0: `results[i]` MUST line up 1-1 with `specs[i]` — the round policy
 * pairs a spec with its result BY INDEX. A fixed-size array (seeded with a
 * dense placeholder per spec) + each spec's ORIGINAL index guarantees it; the
 * old push-order (all fresh first, then all recalls) shifted every result after
 * the first recall (live session `01a28efb`: verifier results landed on recall
 * scopes). Recalls start IMMEDIATELY — concurrent with the fresh spawn — instead
 * of waiting for every verifier to finish before a red tab can be reused.
 *
 * SA4E-454 Part B: when a worker reports OUT_OF_SCOPE, parse it, record a
 * routing lesson, and re-route the scope to the suggested role (max 1 hop,
 * no ping-pong).
 */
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
  const enriched = prefetch ? await enrichWithPrefetch(specs, prefetch) : specs;
  const results: ParallelWorkerResult[] = enriched.map(unspawnedResult);
  const freshSpecs: WorkerSpec[] = [];
  const freshAt: number[] = [];
  const recalls: Promise<void>[] = [];
  enriched.forEach((spec, idx) => {
    if (!spec.recallTabId) { freshSpecs.push(spec); freshAt.push(idx); return; }
    onProgress?.(`♻️ Recall worker ${spec.recallTabId} — reuse its context (no re-read)…`);
    recalls.push(recallWorker(callerTabId, bus, spec, mode, round).then((res) => { results[idx] = res; }));
  });
  const fresh = freshSpecs.length > 0
    ? spawnFreshWorkers(callerTabId, bus, freshSpecs, mode, tabManager, round, deadlineAt, onProgress)
    : Promise.resolve([] as ParallelWorkerResult[]);
  const [freshResults] = await Promise.all([fresh, Promise.all(recalls)]);
  freshResults.forEach((res, i) => { const idx = freshAt[i]; if (idx !== undefined) results[idx] = res; });

  // SA4E-454 Part B: detect OUT_OF_SCOPE replies → record lesson + re-route once.
  // AWAIT the re-route workers: when spawnRound() returns, results[i] already
  // holds the new worker's output (no stale OUT_OF_SCOPE reply leaks out).
  await handleScopeMismatchReroute(results, enriched, {
    callerTabId,
    spawnRerouted: (spec) => spawnFreshWorkers(
      callerTabId, bus, [spec], mode, tabManager, round, deadlineAt, onProgress,
    ),
  });

  return results;
}
