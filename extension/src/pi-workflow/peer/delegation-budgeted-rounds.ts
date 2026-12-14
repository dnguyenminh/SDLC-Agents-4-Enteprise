/**
 * SA4E-445 JJ27 — budgeted delegation rounds with real-files-in-scope tracking.
 *
 * Extracted from delegation-blocking.ts to keep each file ≤200 lines
 * and each function ≤20 lines.
 *
 * JJ27: pre-compute realFilesInScope for each scope to detect scope exhaustion.
 */
import { listScopeFiles } from './worker-scope-prefetch.js';
import { singleFileScopePath } from './delegation-scope-single-file.js';
import { getAgentRuns } from './agent-runs.js';
import { budgetExpired, budgetGapRound, runOneRound, quoteMatchedScopes } from './delegation-blocking.js';
import { nextRoundSpecs } from './delegation-round-policy.js';
import type { DelegateContext } from './delegation-context.js';
import type { DelegationRound } from './delegation-rounds.js';
import type { WorkerSpec } from './delegation-types.js';

const MAX_DELEGATION_ROUNDS = 10;

/**
 * Pre-compute realFilesInScope map for scope exhaustion detection.
 *
 * SA4E-445 MỤC 2b: a scope that IS ONE FILE (or a `#L1-500` line-range of
 * it) has exactly ONE real file — the pre-fetch cannot list a file, so the
 * map used to hold `[]` ⇒ `scopeExhausted` was ALWAYS false ⇒ Round 2
 * retried the whole file the worker had already read 100 %.
 */
export function computeRealFilesInScope(
  ctx: DelegateContext,
  specs: WorkerSpec[],
): Map<string, string[]> {
  const realFilesInScope = new Map<string, string[]>();
  for (const spec of specs) {
    if (!spec.scope) continue;
    realFilesInScope.set(spec.scope, realFilesOfScope(ctx.workspaceRoot, spec.scope));
  }
  return realFilesInScope;
}

/** The real files of one scope (a scope that IS one file resolves to itself). */
function realFilesOfScope(workspaceRoot: string, scope: string): string[] {
  const single = singleFileScopePath(workspaceRoot, scope);
  if (single) return [single];
  const result = listScopeFiles(workspaceRoot, scope, { excludeTests: true });
  return Array.isArray(result) ? result : result.files;
}

/** Run one iteration of the delegation round loop. */
async function runDelegationRound(
  ctx: DelegateContext,
  current: WorkerSpec[],
  round: number,
  startedAt: number,
  deadlineAt: number | undefined,
  realFilesInScope: Map<string, string[]>,
  onProgress?: (label: string) => void,
): Promise<{ rounds: DelegationRound[]; current: WorkerSpec[]; stopped: boolean }> {
  const rounds: DelegationRound[] = [];
  if (budgetExpired(startedAt)) {
    rounds.push(budgetGapRound(round, current));
    return { rounds, current: [], stopped: true };
  }
  const entry = await runOneRound(ctx, current, round, startedAt, deadlineAt, onProgress);
  rounds.push(entry);
  const next = nextRoundSpecs(entry, {
    registry: getAgentRuns(),
    startedAt,
    quoteMatchedScopes: quoteMatchedScopes(ctx),
    realFilesInScope,
    // SA4E-445 r23: the round policy rebuilds a verifier brief from the
    // HOST-VERIFIED findings when the reply prose is DEAD — it needs the
    // coordinator tab (the owner of the findings index) + the workspace.
    workspaceRoot: ctx.workspaceRoot,
    sessionId: ctx.callerTabId,
  });
  return { rounds, current: next, stopped: false };
}

/** Run the divide-and-conquer rounds (bounded by the wall-clock budget). */
export async function runBudgetedRounds(
  ctx: DelegateContext,
  specs: WorkerSpec[],
  startedAt: number,
  deadlineAt: number | undefined,
  onProgress?: (label: string) => void,
): Promise<DelegationRound[]> {
  const rounds: DelegationRound[] = [];
  let current = specs;
  const realFilesInScope = computeRealFilesInScope(ctx, specs);

  for (let round = 1; round <= MAX_DELEGATION_ROUNDS && current.length > 0; round++) {
    const result = await runDelegationRound(ctx, current, round, startedAt, deadlineAt, realFilesInScope, onProgress);
    rounds.push(...result.rounds);
    current = result.current;
    if (result.stopped) break;
  }
  return rounds;
}