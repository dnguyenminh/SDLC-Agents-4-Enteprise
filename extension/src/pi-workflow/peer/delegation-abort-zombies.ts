/**
 * SA4E-454 m3 — the FINALIZE step of the BLOCKING delegation (Bug #1 + Bug #3).
 *
 * Bug #1 (UAT 2026-12-14, 22:04:19): a round-2 worker (`1df31a80-r2`) kept
 * running 6+ minutes AFTER the delegation deadline — the blocking wait had
 * expired and the background collector was attached, but NOTHING ever
 * aborted the worker, so it burned a 5-minute request into
 * `Request timed out.`. Here every result still 'running' when `runRounds`
 * ENDS is aborted (host abort + task cancel + run kill). The between-rounds
 * wait of delegation-settle.ts is UNTOUCHED — a worker is only aborted when
 * the whole delegation is over, never mid-round.
 *
 * Bug #3: `roundsDoneNotice` builds the final per-round tally the coordinator
 * chat sees (status block via onPlan + working-status line via onProgress).
 */
import { killWorkerRun } from './agent-run-claim.js';
import { peerError } from './errors.js';
import type { DelegateContext } from './delegation-context.js';
import type { DelegationRound } from './delegation-types.js';
import type { ParallelWorkerResult } from './types.js';

/** Abort the worker's cached session host (dynamic import — avoids a cycle). */
async function abortWorkerHost(workspaceRoot: string, workerId: string): Promise<void> {
  try {
    const m = await import('../session-host/registry.js');
    await m.abortSessionHost(workspaceRoot, workerId);
  } catch { /* best-effort — the run kill below is the guarantee */ }
}

/** Abort ONE still-running worker: host abort + task cancel + run kill. */
async function abortOneZombie(ctx: DelegateContext, res: ParallelWorkerResult): Promise<void> {
  await abortWorkerHost(ctx.workspaceRoot, res.workerId);
  if (res.taskId) {
    try {
      ctx.bus.deps.tasks.setCancelled(
        res.taskId,
        peerError('PEER_009', 'delegation ended — the still-running worker was aborted'),
      );
    } catch { /* the task may already be terminal */ }
  }
  killWorkerRun(res.runId, 'delegation ended while the worker was still running');
}

/** Abort every worker still 'running' when the delegation ends. */
export async function abortZombieWorkers(ctx: DelegateContext, rounds: readonly DelegationRound[]): Promise<void> {
  for (const round of rounds) {
    for (const res of round.results) {
      if (res.status === 'running') await abortOneZombie(ctx, res);
    }
  }
}

/** The final notice: per-round fulfilled tally + the aborted late workers. */
export function roundsDoneNotice(rounds: readonly DelegationRound[]): string {
  const tally = rounds.map((r) => {
    const done = r.results.filter((x) => x.status === 'fulfilled').length;
    return `Vòng ${r.round}: ${done}/${r.results.length}`;
  });
  const late = rounds.reduce((n, r) => n + r.results.filter((x) => x.status === 'running').length, 0);
  const latePart = late > 0 ? ` · ${late} quá hạn đã dừng` : '';
  return `✅ Subagents hoàn tất (${tally.join(' · ')}${latePart}) — đang tổng hợp báo cáo cuối…`;
}

/**
 * The FINALIZE step of `runRounds` (Bug #1 + Bug #3, kept out of the
 * 20-line limit of `runRounds`): abort the zombies, emit the tally notice
 * and the synthesis working-status, and return the fulfilled worker count.
 */
export async function finalizeRounds(
  ctx: DelegateContext,
  rounds: readonly DelegationRound[],
  onProgress?: (label: string) => void,
): Promise<number> {
  // SA4E-454 m3 Bug #1: NO worker may outlive the delegation.
  await abortZombieWorkers(ctx, rounds);
  // SA4E-454 m3 Bug #3: the tally rides onProgress (the adapter maps an
  // "✅ …" label to BOTH the working status and the onPlan status block) —
  // onPlan itself stays single-call, the old contract is unchanged.
  onProgress?.(roundsDoneNotice(rounds));
  onProgress?.('📝 Đang tổng hợp báo cáo cuối…');
  return rounds.reduce((n, r) => n + r.results.filter((x) => x.status === 'fulfilled').length, 0);
}
