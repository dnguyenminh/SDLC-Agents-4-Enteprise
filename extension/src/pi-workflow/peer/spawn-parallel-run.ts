/**
 * SA4E-454 1D-4b — the bounded + 429-paced worker run of a parallel spawn.
 * Split out of spawn-parallel.ts so every file stays inside the 200-line
 * budget (repo standard: ≤200 lines/file, ≤20 lines/function).
 */
import { pLimit } from '../../pi-agent/map-reduce/p-limit.js';
import { sleep } from '../../pi-agent/context-retrieval/search-provider.js';
import { getStaggerDelay, is429Text, noteWorkerResult429, resetPacingState } from './spawn-concurrency.js';
import { runParallelWorker } from './spawn-parallel-worker.js';
import type { ParallelWorkerContext } from './spawn-parallel-setup.js';
import type { ParallelWorkerResult } from './types.js';
import type { SpawnWorkerSpec } from './spawn-types.js';

/** Map one settled promise to a worker result. */
export function mapSettled(
  settled: PromiseSettledResult<ParallelWorkerResult>,
  worker: SpawnWorkerSpec,
): ParallelWorkerResult {
  if (settled.status === 'fulfilled') return settled.value;
  return {
    workerId: 'unknown', role: worker.role ?? '', title: worker.title,
    status: 'rejected', output: '',
    error: settled.reason instanceof Error ? settled.reason.message : String(settled.reason),
    evidenceIds: [],
  };
}

/**
 * SA4E-454 m3 Bug #3 — the per-worker-done progress label (round + tally).
 * `Doer` = a review/recreate worker, `Verifier` = a round-2 verify worker.
 */
function reportWorkerDone(
  ctx: ParallelWorkerContext, res: ParallelWorkerResult, done: number, total: number,
): void {
  if (!ctx.onProgress) return;
  const kind = res.isVerifier === true ? 'Verifier' : 'Doer';
  ctx.onProgress(`⚡ Vòng ${ctx.round ?? 1} (${kind}): ${done}/${total} xong — đang chạy…`);
}

/** Run ONE worker slot: stagger → run → 429 pacing → progress label. */
async function runOneSlot(
  ctx: ParallelWorkerContext,
  worker: SpawnWorkerSpec,
  st: { spawned: number; done: number },
  total: number,
): Promise<ParallelWorkerResult> {
  const stagger = st.spawned > 0 ? getStaggerDelay(ctx.callerTabId) : 0;
  st.spawned += 1;
  if (stagger > 0) await sleep(stagger);
  const result = await runParallelWorker(ctx, worker);
  // SA4E-454 review P2: a 429 worker paces the caller MID-BATCH.
  noteWorkerResult429(ctx.callerTabId, result.error);
  st.done += 1;
  reportWorkerDone(ctx, result, st.done, total);
  return result;
}

/**
 * Run the workers of a parallel spawn with a bounded parallelism.
 * SA4E-454 1D-4b: while 429 pacing is active the spawn starts are staggered
 * (2s–5s apart) instead of bursting; a worker that died with a 429 paces the
 * caller's NEXT spawns (concurrency 1 + stagger), a clean run resets it.
 */
export async function runBlockingWorkers(
  ctx: ParallelWorkerContext,
  workers: SpawnWorkerSpec[],
  concurrency: number,
): Promise<ParallelWorkerResult[]> {
  const limit = pLimit(concurrency);
  const st = { spawned: 0, done: 0 };
  const promises = workers.map((worker) => limit(() => runOneSlot(ctx, worker, st, workers.length)));
  const settled = await Promise.allSettled(promises);
  const results = settled.map((s, idx) => mapSettled(s, workers[idx]!));
  // A clean run (no 429 at all) resets the pacing; any 429 was recorded mid-batch.
  if (!results.some((r) => r.error && is429Text(r.error))) resetPacingState(ctx.callerTabId);
  return results;
}
