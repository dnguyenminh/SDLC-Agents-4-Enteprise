/**
 * SA4E-445 fix #7 — claim the ownership scope + open the agent run.
 *
 * ONE helper for BOTH spawn paths (blocking and async). The async path is the
 * DEFAULT delegation mode (resolveDelegationMode), so the scope ownership and
 * the queryable run state MUST be applied there too — otherwise the duplicate
 * prevention only protects the blocking branch.
 *
 * The claim happens BEFORE the tab is created: the second claim on a live
 * scope is refused, so the same scope can never be reviewed twice in parallel
 * (UAT 2026-11-27: qa R1 and qa R2 reviewed e2e/src concurrently for 36 min).
 */
import { v4 as uuidv4 } from 'uuid';
import { deathKindOf, getAgentRuns, normalizeScopeKey, type AgentRunRegistry } from './agent-runs.js';
import { claimScope } from './scope-ownership.js';

/** The result of claiming a scope for a new agent run. */
export type RunClaim =
  | { ok: true; runId: string; scope: string }
  | { ok: false; reason: string };

/** The inputs of one worker run. */
export interface WorkerRunInput {
  scope?: string;
  role: string;
  title: string;
  parentTabId: string;
  round?: number;
  attempt?: number;
  isVerifier?: boolean;
}

/** Open the run in the registry (the queryable state of the agent). */
function openRun(input: WorkerRunInput, runId: string, scope: string, registry: AgentRunRegistry): void {
  registry.open({
    runId,
    tabId: '',
    parentTabId: input.parentTabId,
    role: input.role,
    scope,
    title: input.title,
    round: input.round ?? 1,
    attempt: input.attempt ?? 1,
    state: 'spawning',
    startedAt: new Date().toISOString(),
    filesCovered: [],
  });
}

/**
 * Claim the scope and open the run.
 *
 * The claim is refused when another LIVE run already owns the scope.
 */
export function claimWorkerRun(input: WorkerRunInput, registry: AgentRunRegistry = getAgentRuns()): RunClaim {
  const scope = normalizeScopeKey(input.scope ?? '');
  const runId = `run-${uuidv4()}`;
  if (scope) {
    const claim = claimScope(registry, { scope, runId, parentTabId: input.parentTabId });
    if (!claim.ok) return { ok: false, reason: claim.reason };
  }
  openRun(input, runId, scope, registry);
  return { ok: true, runId, scope };
}

/** The run reached a terminal state with a report — the scope is free again. */
export function finishWorkerRun(runId: string | undefined, registry: AgentRunRegistry = getAgentRuns()): void {
  if (!runId) return;
  registry.markFinished(runId);
}

/** The run DIED — the parent may recreate it once (the death budget stops the loop). */
export function killWorkerRun(
  runId: string | undefined,
  error: string | undefined,
  registry: AgentRunRegistry = getAgentRuns(),
): void {
  if (!runId) return;
  registry.markDead(runId, deathKindOf(error), error);
}
