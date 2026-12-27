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
import { is429Text } from './spawn-concurrency.js';
import { PEER_429_MAX_DELAY_MS } from './peer-transient-policy.js';
import { sleep } from '../../pi-agent/context-retrieval/search-provider.js';
import type { DelegateContext } from './delegation-context.js';
import type { DelegationRound } from './delegation-rounds.js';
import type { WorkerSpec } from './delegation-types.js';

const MAX_DELEGATION_ROUNDS = 10;
/**
 * SA4E-454 dot 8.7.8 — the wait between rounds when a worker died with a
 * provider 429. Recreating IMMEDIATELY re-collided with the same rate-limit
 * window (live session `01a2843d`: every recreate died with 429 too), so the
 * coordinator waits it out before re-spawning the dead scopes. With dot
 * 8.7.7 the worker itself already absorbs transient 429s, so only a REAL
 * rate-limit storm reaches this branch.
 */
export const RECREATE_RATE_LIMIT_DELAY_MS = 30_000;

/** True when any result of the round died with a provider rate limit (429). */
export function roundHadRateLimitDeath(round: DelegationRound): boolean {
  return round.results.some((res) => Boolean(res.error) && is429Text(res.error ?? ''));
}

/**
 * SA4E-454 dot 8.7.25 — cap of the exponential 429 backoff (3 min). A rate-limit
 * window LONGER than the fixed 30s gap needs a longer wait before the recreate
 * re-collides with it. SA4E-454: tied to PEER_429_MAX_DELAY_MS (the single
 * source of truth in peer-transient-policy.ts) so the two backoff curves can
 * never drift apart again.
 */
export const RATE_LIMIT_BACKOFF_MAX_MS = PEER_429_MAX_DELAY_MS;

/**
 * SA4E-454 dot 8.7.25 — the wait before recreating 429-dead workers grows
 * EXPONENTIALLY with the consecutive 429 rounds (30s, 60s, 120s, 180s cap).
 * dot 8.7.8's FIXED 30s gap re-collided with a rate-limit window longer than
 * 30s + the ~84s LLM-call retry, so the verifier died again and again and the
 * budget abandoned it UNVERIFIED (live session `28c9e0e1`). n=1 stays at
 * RECREATE_RATE_LIMIT_DELAY_MS (the dot 8.7.8 contract is preserved).
 */
export function rateLimitBackoffMs(consecutive429Rounds: number): number {
  const exp = RECREATE_RATE_LIMIT_DELAY_MS * Math.pow(2, Math.max(0, consecutive429Rounds - 1));
  return Math.min(exp, RATE_LIMIT_BACKOFF_MAX_MS);
}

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

/**
 * The RoundContext the round policy needs (scope ownership + death budget).
 *
 * SA4E-454 P0: `isTabAlive` lets the policy RECALL a dead worker only while its
 * tab is STILL in the PeerRegistry — a tab the user closed by hand falls back to
 * a fresh recreate instead of recalling a dead id (PEER_001 + locked scope).
 */
function roundContextFor(ctx: DelegateContext, startedAt: number, realFilesInScope: Map<string, string[]>) {
  return {
    registry: getAgentRuns(),
    startedAt,
    quoteMatchedScopes: quoteMatchedScopes(ctx),
    realFilesInScope,
    workspaceRoot: ctx.workspaceRoot,
    sessionId: ctx.callerTabId,
    isTabAlive: (tabId: string) => Boolean(ctx.bus?.deps?.registry?.getEntry(tabId)),
  };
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
  const next = nextRoundSpecs(entry, roundContextFor(ctx, startedAt, realFilesInScope));
  return { rounds, current: next, stopped: false };
}

/**
 * SA4E-454 dot 8.7.25 — wait out the rate-limit window before recreating 429-dead
 * workers. The backoff GROWS with the consecutive 429 rounds (dot 8.7.8's fixed
 * 30s re-collided with a longer window and the verifier died repeatedly); a clean
 * round (or no remaining scope) RESETS the streak. Returns the new streak count.
 */
async function pace429Recreate(
  hadRateLimitDeath: boolean, hasRemainingScope: boolean, consecutive: number,
  onProgress?: (label: string) => void,
): Promise<number> {
  if (!hadRateLimitDeath || !hasRemainingScope) return 0;
  const streak = consecutive + 1;
  const waitMs = rateLimitBackoffMs(streak);
  onProgress?.(`⏳ Rate limit (429) — chờ ${Math.round(waitMs / 1000)}s (lần liên tiếp ${streak}) cho cửa sổ rate-limit reset trước khi spawn lại worker…`);
  await sleep(waitMs);
  return streak;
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
  let consecutive429 = 0;
  const realFilesInScope = computeRealFilesInScope(ctx, specs);

  for (let round = 1; round <= MAX_DELEGATION_ROUNDS && current.length > 0; round++) {
    const result = await runDelegationRound(ctx, current, round, startedAt, deadlineAt, realFilesInScope, onProgress);
    rounds.push(...result.rounds);
    current = result.current;
    if (result.stopped) break;
    consecutive429 = await pace429Recreate(
      result.rounds.some(roundHadRateLimitDeath), current.length > 0, consecutive429, onProgress,
    );
  }
  return rounds;
}