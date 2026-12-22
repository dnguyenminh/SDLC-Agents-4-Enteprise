/**
 * SA4E-445 — the BLOCKING branch of the auto-delegation (divide-and-conquer
 * rounds: review → verify → recreate).
 *
 * Extracted from auto-delegate.ts (fix #7) to keep that file inside the
 * 200-line budget.
 *
 * SA4E-445 fix #7: a round only advances when its workers are TERMINAL — a
 * worker that outlived the blocking wait is awaited inside the delegation
 * budget instead of being re-spawned (UAT 2026-11-27: the same scope was
 * reviewed three times in parallel because the live worker looked "failed").
 *
 * SA4E-445 fix #9: the branch computes ONE absolute deadline
 * (`startedAt + delegationBudgetMs()`) and propagates it into the blocking
 * round — the budget was only checked BETWEEN rounds, so one round could
 * overrun the whole delegation budget by 10+ minutes.
 *
 * `runBudgetedRounds` is delegated to `delegation-budgeted-rounds.ts`.
 */
import { spawnRound } from './delegation-spawn.js';
import { WORKER_FINDINGS_VERIFY_DIRECTIVE } from './findings-directive.js';
import { coordinatorClosingDirective, coordinatorLanguageLine } from './coordinator-language.js';
import {
  MAX_DELEGATION_ROUNDS, buildInitialSpecs, gapRound, nextRoundSpecs,
  type DelegationRound, type WorkerSpec,
} from './delegation-rounds.js';
import { settleRunningWorkers } from './delegation-settle.js';
import { budgetExpired, delegationBudgetMs } from './delegation-budget.js';
import { delegationDeadlineAt } from './spawn-deadline.js';
import { getAgentRuns } from './agent-runs.js';
import { buildRoundsSummary } from './delegation-summary.js';
import { buildVerifiedFindingsTable, maxVerifiedFindingsForWindow } from './verified-findings-table.js';
import { getSessionHostGatewayContext } from './session-gateway.js';
import { readWorkerFindingsIndex } from '../session-host/worker-findings-index.js';
import type { WorkerFindingIndexEntry } from '../session-host/worker-findings-types.js';
import { quoteMatchedScopeSet } from './delegation-quote-matched.js';
import { formatUnscannedDirsLine } from './delegation-unscanned-dirs.js';
import { listScopeFiles } from './worker-scope-prefetch.js';
import { runBudgetedRounds } from './delegation-budgeted-rounds.js';
import { finalizeRounds } from './delegation-abort-zombies.js';
import type { AutoDelegateHooks } from './delegation-plan-emit.js';
import type { AutoDelegateResult, DelegateContext } from './delegation-context.js';
import type { RoleScopeAssignment } from './models/role-keywords.js';

/** Run ONE round: spawn, await the late workers, and record the round. */
export async function runOneRound(
  ctx: DelegateContext,
  specs: WorkerSpec[],
  round: number,
  startedAt: number,
  deadlineAt?: number,
  onProgress?: (label: string) => void,
): Promise<DelegationRound> {
  // SA4E-454 m3 Bug #3: the round-start label — the chat is never blind.
  onProgress?.(`⚡ Vòng ${round} bắt đầu: ${specs.length} worker(s)…`);
  const raw = await spawnRound(ctx.callerTabId, ctx.bus, specs, 'blocking', ctx.tabManager, round, deadlineAt, {
    workspaceRoot: ctx.workspaceRoot,
    ...(ctx.mcpBridge ? { bridge: ctx.mcpBridge } : {}),
  }, onProgress);
  const results = await settleRunningWorkers(raw, {
    bus: ctx.bus, callerTabId: ctx.callerTabId, workspaceRoot: ctx.workspaceRoot,
    round, startedAt, tabManager: ctx.tabManager,
  });
  return { round, specs, results };
}

/** The GAP round of a delegation whose budget is exhausted. */
export function budgetGapRound(round: number, specs: readonly WorkerSpec[]): DelegationRound {
  return gapRound(round, specs, 'delegation budget exhausted');
}

/**
 * SA4E-445 PHẦN 18 (`JJ32`) — the scope FAMILIES that already have
 * quote-matched findings (a `submit_finding` finding whose quote matched the
 * real source). Such a scope MUST reach a verifier round even when the reply
 * text was lost — the verifier alone may raise it to VERIFIED.
 * (The rule lives ONCE, in `delegation-quote-matched.ts`.)
 */
export function quoteMatchedScopes(ctx: DelegateContext): ReadonlySet<string> {
  return quoteMatchedScopeSet(ctx.callerTabId, ctx.workspaceRoot);
}

/** Re-export runBudgetedRounds for delegation-rounds.ts and other callers. */
export { runBudgetedRounds };

/** The rounds of the BLOCKING branch (bounded by the wall-clock budget). */
async function runRoundLoop(
  ctx: DelegateContext,
  task: string,
  roles: readonly string[],
  assignments: readonly RoleScopeAssignment[],
  onProgress?: (label: string) => void,
): Promise<DelegationRound[]> {
  const specs = buildInitialSpecs(task, roles, ctx.effectiveScopes, assignments, ctx.nCtxDetected, ctx.accessMode);
  const startedAt = Date.now();
  // SA4E-445 fix #9: ONE absolute deadline for the whole delegation — the
  // blocking round may never wait past it (the budget was only checked
  // BETWEEN rounds, so one round could overrun it by 10+ minutes).
  const deadlineAt = delegationDeadlineAt(startedAt, delegationBudgetMs());
  return await runBudgetedRounds(ctx, specs, startedAt, deadlineAt, onProgress);
}

/**
 * The summary of the BLOCKING branch.
 *
 * SA4E-445 vá 4 (mục 4a): the CLOSING directive is the LAST line — right after
 * the `[HOST-VERIFIED STRUCTURED FINDINGS]` table. The language line in the
 * middle of the summary was ignored by the 16K coordinator (UAT r2): it read
 * the scope table, the citation contract and the verified findings AFTER the
 * language line and wrote the report in English.
 *
 * SA4E-445 UAT-7e010c33 (U1): the UNSCANNED DIRS line sits right BEFORE the
 * closing directive — the coordinator names a REAL gap instead of inventing a
 * service/file/migration name (the live report invented ~20 of them).
 */
export function buildBlockingSummary(
  planSummary: string,
  rounds: DelegationRound[],
  index: readonly WorkerFindingIndexEntry[],
  verifiedTable: string,
  tabId: string | undefined,
  unscannedDirs: readonly string[] = [],
): string {
  const body = buildRoundsSummary(
    rounds, WORKER_FINDINGS_VERIFY_DIRECTIVE, index, coordinatorLanguageLine(tabId),
  );
  const dirsLine = formatUnscannedDirsLine(unscannedDirs);
  const dirsPart = dirsLine ? `${dirsLine}\n\n` : '';
  return `${planSummary}\n\n${body}\n\n${verifiedTable}\n\n${dirsPart}${coordinatorClosingDirective(tabId)}`;
}

/** The BLOCKING branch result: the findings index + the fulfilled count. */
export async function runRounds(
  ctx: DelegateContext,
  task: string,
  roles: readonly string[],
  assignments: readonly RoleScopeAssignment[],
  planSummary: string,
  hooks?: AutoDelegateHooks,
): Promise<AutoDelegateResult> {
  const rounds = await runRoundLoop(ctx, task, roles, assignments, hooks?.onProgress);
  // SA4E-454 m3 Bug #1 + #3: finalize = abort zombies + tally + synthesis status.
  const ok = await finalizeRounds(ctx, rounds, hooks?.onProgress);
  // SA4E-445 Z3: the coordinator also receives the HOST-VERIFIED table — the
  // findings that really exist in the source (verified at submit time).
  // SA4E-454 dot 8.7.3 Muc 3: the table ceiling scales with the CALLER's window
  // (registry first, captured gateway context fallback — the same pattern as
  // `worker-findings-tool-execute.ts:55`), so 128K shows all real findings.
  const callerNCtx = ctx.bus.deps?.registry?.getEntry(ctx.callerTabId)?.nCtxDetected
    ?? getSessionHostGatewayContext()?.nCtxDetected;
  const verifiedTable = buildVerifiedFindingsTable(ctx.callerTabId, ctx.workspaceRoot, maxVerifiedFindingsForWindow(callerNCtx));
  return {
    // SA4E-445 v2.6: the summary carries the findings INDEX only — text stays in the KB.
    summary: buildBlockingSummary(
      planSummary, rounds, readWorkerFindingsIndex(ctx.callerTabId, ctx.workspaceRoot),
      verifiedTable, ctx.callerTabId, ctx.unscannedDirs ?? [],
    ),
    workerCount: ok,
  };
}

/** Re-export budgetExpired for delegation-budgeted-rounds.ts. */
export { budgetExpired };