/**
 * SA4E-445 — auto-delegation for SMALL-tier models (divide-and-conquer).
 *
 * Small models (16K) must NOT do the work themselves — when they try, their
 * own context fills up and the report degrades into invented content (UAT
 * export 212139: the coordinator burned 85 tool calls and produced a
 * hallucinated report). Their job is COORDINATION: spawn workers, collect
 * verified findings, synthesize.
 *
 * This module runs the divide-and-conquer strategy FOR the model:
 *   - Blocking mode: runs up to MAX_DELEGATION_ROUNDS rounds — round 1 reviews,
 *     round 2 verifies successful findings + recreates the dead agents, round 3
 *     is the last pass — then injects ONE consolidated summary (every round's
 *     findings + verification verdicts) into the prompt.
 *   - Async mode: spawns the workers in the background and returns a note; the
 *     consolidated summary arrives later (finalizeAsyncWorkers).
 *
 * Safety rails:
 *  - Only called for small tier (nCtx <= 16K).
 *  - Only for large/multi-area tasks (isLargeTask keywords).
 *  - Only ONCE per user turn (caller tracks the tab id; rounds run INSIDE the call).
 *  - Skipped when no tab manager / no real bridge (tests, degraded).
 *  - No per-worker timeout (v2.7, user decision); fail-open (returns undefined on any error).
 *
 * SA4E-445 fix #7: the two branches live in their own modules
 * (delegation-background.ts / delegation-blocking.ts); this file is the facade
 * that resolves the scopes, builds the plan and picks the branch.
 */
import { initPeerRuntime, getPeerTabManager } from './runtime.js';
import { type DelegationMode } from './delegation-spawn.js';
import { runBackground } from './delegation-background.js';
import { runRounds } from './delegation-blocking.js';
import { buildDelegationPlan, decomposeScopes, MAX_DELEGATION_SCOPES } from './delegation-scopes.js';
import { findCodeRoots } from './delegation-scopes-roots.js';
import { splitScopesBalanced } from './delegation-scopes-split.js';
import { buildPlanSummary } from './delegation-summary.js';
import { assignRolesToScopes } from './role-affinity.js';
import { computeUnscannedDirs } from './delegation-unscanned-dirs.js';
import { writeUnscannedDirs } from './delegation-unscanned-dirs-store.js';
import { emitPlan, type AutoDelegateHooks } from './delegation-plan-emit.js';
import type { PrefetchBridge } from './worker-scope-prefetch.js';
import type { AutoDelegateResult, DelegateContext } from './delegation-context.js';
import type { RoleScopeAssignment } from './models/role-keywords.js';
import type { PeerBus } from './bus.js';

/** Roles auto-spawned for a large task when the caller does not name any. */
const AUTO_DELEGATE_ROLES = ['dev-agent', 'qa-agent'] as const;

export type { AutoDelegateResult, DelegateContext } from './delegation-context.js';

/** Delegation strategy — does the delegated work BLOCK the parent or run PARALLEL? */
export type { DelegationMode } from './delegation-spawn.js';

/**
 * SA4E-445 P3.5: decide whether the delegated work BLOCKS the parent or runs
 * in PARALLEL. Default is now ASYNC so the parent works on its OWN scope while
 * workers run (share the load → finish faster). Only BLOCK when the task
 * explicitly asks to wait for results before continuing.
 */
export function resolveDelegationMode(task: string): DelegationMode {
  return /\b(wait for|chờ|kết quả ngay|tổng hợp ngay|synthesize now)\b/i.test(task ?? '')
    ? 'blocking'
    : 'async';
}

/** The registry entry of the caller (the workspace root + the detected window). */
function callerEntryOf(bus: PeerBus, callerTabId: string): { workspaceRoot?: string; nCtxDetected?: number } | undefined {
  return (bus as { deps?: { registry?: { getEntry?: (id: string) => { workspaceRoot?: string; nCtxDetected?: number } | undefined } } })
    .deps?.registry?.getEntry?.(callerTabId);
}

/** The dirs the gaps are measured against (the REQUESTED scopes, else the code roots). */
function gapRootsOf(scopes: readonly string[] | undefined, workspaceRoot: string): string[] {
  if (scopes && scopes.length > 0) return [...scopes];
  return findCodeRoots(workspaceRoot);
}

/** The scope plan of one delegation (the balanced final list + the gap roots). */
function planScopes(
  workspaceRoot: string,
  numRoles: number,
  scopes: readonly string[] | undefined,
  nCtx: number | undefined,
): { effectiveScopes: string[]; gapRoots: string[] } {
  const rawScopes = scopes && scopes.length > 0 ? [...scopes] : decomposeScopes(workspaceRoot, numRoles, nCtx);
  const gapRoots = gapRootsOf(scopes, workspaceRoot);
  const effectiveScopes = rawScopes.length > 0
    ? splitScopesBalanced(workspaceRoot, rawScopes, MAX_DELEGATION_SCOPES, nCtx)
    : [];
  return { effectiveScopes, gapRoots };
}

/**
 * Resolve the workspace root + the effective scopes (fail-open).
 *
 * SA4E-445 AA6/Z4: `splitOversizedScopes` ALWAYS runs on the 16K tier — even
 * for the LLM-chosen broad roots (`backend/src`), which otherwise gave ONE
 * worker a folder with 20+ sub-modules (the worker could hold ~10 files).
 *
 * SA4E-445 UAT-7e010c33 (U1): the RAW scopes vs the FINAL scopes ⇒ the dirs
 * that NOBODY scanned are known (the coordinator names a REAL gap).
 */
export function resolveScopes(
  bus: PeerBus,
  callerTabId: string,
  roles: readonly string[],
  scopes?: readonly string[],
  explicitNCtx?: number,
): { workspaceRoot: string; effectiveScopes: string[]; unscannedDirs: string[]; nCtxDetected?: number } {
  let workspaceRoot = '';
  let effectiveScopes: string[] = [];
  let gapRoots: string[] = [];
  let nCtxDetected: number | undefined;
  try {
    const callerEntry = callerEntryOf(bus, callerTabId);
    workspaceRoot = callerEntry?.workspaceRoot ?? '';
    // SA4E-445 Z1/AA6: the EXPLICIT nCtx (the adapter's detected window)
    // wins over the registry (the worker prompt states the REAL ceiling).
    const effectiveNCtx = explicitNCtx ?? callerEntry?.nCtxDetected;
    nCtxDetected = effectiveNCtx;
    const plan = planScopes(workspaceRoot, roles.length, scopes, effectiveNCtx);
    effectiveScopes = plan.effectiveScopes;
    gapRoots = plan.gapRoots;
  } catch { /* no scopes → workers get the raw task */ }
  const unscannedDirs = computeUnscannedDirs(workspaceRoot, gapRoots, effectiveScopes);
  return { workspaceRoot, effectiveScopes, unscannedDirs, nCtxDetected };
}

/** Build the role<->scope pairing + the plan (emitted to the user BEFORE spawn). */
function buildPlan(
  roles: readonly string[],
  effectiveScopes: string[],
  task: string,
  hooks?: AutoDelegateHooks,
): { assignments: RoleScopeAssignment[]; planSummary: string } {
  // SA4E-445: PLAN FIRST — pair each role with a narrow scope + focused task,
  // render the plan as an ASCII activity diagram, and inject it so the parent
  // (and the user) see which task goes to which agent BEFORE results arrive.
  // B2: ONE role<->scope pairing shared by the plan, the summary and the workers.
  const assignments = assignRolesToScopes(roles, effectiveScopes);
  const plan = buildDelegationPlan(roles, effectiveScopes, task, assignments);
  // B4: the user sees the full ASCII plan BEFORE any worker spawns; the model
  // prompt only carries the compact role -> scope list.
  if (plan.length > 0) emitPlan(hooks, buildPlanSummary(plan, task));
  return { assignments, planSummary: buildPlanSummary(plan, task, { compact: true }) };
}

/**
 * Spawn a bounded set of workers for a large task (divide-and-conquer rounds).
 * Returns undefined when delegation is not possible (fail-open).
 */
export async function autoDelegateLargeTask(
  callerTabId: string,
  task: string,
  roles: readonly string[] = AUTO_DELEGATE_ROLES,
  mode: DelegationMode = resolveDelegationMode(task),
  scopes?: readonly string[],
  hooks?: AutoDelegateHooks,
  deps?: { mcpBridge?: PrefetchBridge; nCtx?: number; accessMode?: 'read-only' | 'write' },
): Promise<AutoDelegateResult | undefined> {
  const tabManager = getPeerTabManager();
  if (!tabManager) return undefined;
  const bus: PeerBus = initPeerRuntime().bus;
  const { workspaceRoot, effectiveScopes, nCtxDetected, unscannedDirs } = resolveScopes(bus, callerTabId, roles, scopes, deps?.nCtx);
  // SA4E-445 UAT-7e010c33 (U4): the gaps survive the thinking cap (the
  // grounded anchor reads them back from the session evidence).
  writeUnscannedDirs(workspaceRoot, callerTabId, unscannedDirs);
  const { assignments, planSummary } = buildPlan(roles, effectiveScopes, task, hooks);
  const ctx: DelegateContext = {
    callerTabId, bus, tabManager, workspaceRoot, effectiveScopes, nCtxDetected,
    ...(unscannedDirs.length > 0 ? { unscannedDirs } : {}),
    ...(deps?.mcpBridge ? { mcpBridge: deps.mcpBridge } : {}),
    accessMode: deps?.accessMode,
  };
  return mode === 'async'
    ? runBackground(ctx, task, roles, assignments, planSummary)
    // SA4E-454 m3 Bug #3: the hooks (onPlan notice + onProgress labels) ride
    // into the blocking branch — the coordinator chat shows live progress.
    : runRounds(ctx, task, roles, assignments, planSummary, hooks);
}
