/**
 * SA4E-445 — the ASYNC branch of the auto-delegation (parent + workers in
 * PARALLEL).
 *
 * Extracted from auto-delegate.ts (fix #7) to keep that file inside the
 * 200-line budget. The parent takes one scope itself; the workers take the
 * rest. Both run at once, so total time = max(parent, workers).
 */
import { spawnRound } from './delegation-spawn.js';
import { WORKER_PARALLEL_DIRECTIVE } from './findings-directive.js';
import { formatUnscannedDirsLine } from './delegation-unscanned-dirs.js';
import { buildInitialSpecs, type WorkerSpec } from './delegation-rounds.js';
import { resolveWorkloadBalance, type WorkloadBalance } from './delegation-balance.js';
import type { AutoDelegateResult, DelegateContext } from './delegation-context.js';
import type { RoleScopeAssignment } from './models/role-keywords.js';

/** The worker specs of the ASYNC branch (the parent takes one scope itself). */
function backgroundSpecs(
  ctx: DelegateContext,
  task: string,
  roles: readonly string[],
  assignments: readonly RoleScopeAssignment[],
): { balance: WorkloadBalance; workerSpecs: WorkerSpec[] } {
  const balance = resolveWorkloadBalance(ctx.workspaceRoot, ctx.effectiveScopes);
  const workerSpecs = buildInitialSpecs(
    task, roles, balance.workerScopes,
    assignments.filter((a) => balance.workerScopes.includes(a.scope)),
    ctx.nCtxDetected,
    ctx.accessMode,
  );
  return { balance, workerSpecs };
}

/** The directive the parent gets in the ASYNC branch. */
function parentDirective(balance: WorkloadBalance): string {
  if (!balance.parentScope) return 'Workers are running on all scopes — wait for their summary.';
  return `YOU (parent) work on "${balance.parentScope}" NOW — use read_code_block + grep, do NOT wait. ` +
    `Workers are running on [${balance.workerScopes.join(', ') || 'none'}]. When they finish, MERGE their findings with yours.`;
}

/** The summary the parent gets in the ASYNC branch. */
function backgroundSummary(
  workerCount: number,
  scopeList: string,
  planSummary: string,
  directive: string,
  unscannedDirs: readonly string[],
): string {
  const dirsLine = formatUnscannedDirsLine(unscannedDirs);
  const dirsPart = dirsLine ? `\n\n${dirsLine}` : '';
  return (
    `[AUTO-DELEGATION — background] Spawned ${workerCount} worker(s) (${scopeList}).\n\n` +
    planSummary +
    `\n\n${directive}\n\n` +
    `You will receive ONE consolidated findings summary as a message when they finish.\n\n` +
    WORKER_PARALLEL_DIRECTIVE +
    dirsPart
  );
}

/** The ASYNC branch: the parent works in PARALLEL with the workers. */
export async function runBackground(
  ctx: DelegateContext,
  task: string,
  roles: readonly string[],
  assignments: readonly RoleScopeAssignment[],
  planSummary: string,
): Promise<AutoDelegateResult> {
  const { balance, workerSpecs } = backgroundSpecs(ctx, task, roles, assignments);
  if (workerSpecs.length > 0) {
    await spawnRound(ctx.callerTabId, ctx.bus, workerSpecs, 'async', ctx.tabManager, 1, undefined, {
      workspaceRoot: ctx.workspaceRoot,
      ...(ctx.mcpBridge ? { bridge: ctx.mcpBridge } : {}),
    });
  }
  const scopeList = balance.workerScopes.join(', ') || 'none';
  return {
    summary: backgroundSummary(workerSpecs.length, scopeList, planSummary, parentDirective(balance), ctx.unscannedDirs ?? []),
    workerCount: 0,
  };
}
