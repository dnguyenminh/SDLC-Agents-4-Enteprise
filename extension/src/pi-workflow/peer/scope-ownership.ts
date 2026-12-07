/**
 * SA4E-445 fix #7 — exclusive scope ownership + death budget.
 *
 * Rule 1 (no duplicated work): a scope has AT MOST ONE live owner. The claim
 * is taken when a worker is spawned; it is released automatically when the run
 * reaches a terminal state (finished / dead / cancelled). A second claim on a
 * live scope is REFUSED — this is what stops "the same scope reviewed three
 * times in parallel" (UAT 2026-11-27: qa R1∩R2 ran 36 min on e2e/src).
 *
 * Rule 2 (no continuous death): a dead agent is recreated ONCE. After the
 * budget is exhausted the scope is abandoned and reported as a GAP — the
 * parent does NOT loop on a scope that keeps killing its workers.
 */
import {
  getAgentRuns,
  normalizeScopeKey,
  type AgentRun,
  type AgentRunRegistry,
} from './agent-runs.js';
import { MAX_CONSECUTIVE_DEATHS_PER_SCOPE } from './constants.js';

export { MAX_CONSECUTIVE_DEATHS_PER_SCOPE };

/** A refused claim — the caller MUST NOT spawn. */
export interface ScopeRefusal {
  ok: false;
  owner: AgentRun;
  reason: string;
}

/** The result of a scope claim. */
export type ScopeClaim = { ok: true } | ScopeRefusal;

/** Try to take exclusive ownership of a scope for a new run. */
export function claimScope(
  registry: AgentRunRegistry,
  opts: { scope: string; runId: string; parentTabId: string },
): ScopeClaim {
  const key = normalizeScopeKey(opts.scope);
  if (!key) return { ok: true };
  const owner = registry.liveRunForScope(key);
  if (!owner || owner.runId === opts.runId) return { ok: true };
  return {
    ok: false,
    owner,
    reason:
      `DUPLICATE_SCOPE — scope "${key}" is already owned by tab ${owner.tabId || '?'} ` +
      `(${owner.role}, state=${owner.state}, attempt=${owner.attempt}). ` +
      'Do NOT spawn a second worker for it — wait for the owner or query peer_agents.',
  };
}

/** True when the scope may still be recreated (death budget not exhausted). */
export function mayRecreate(
  registry: AgentRunRegistry,
  scope: string,
  maxDeaths: number = MAX_CONSECUTIVE_DEATHS_PER_SCOPE,
): boolean {
  const key = normalizeScopeKey(scope);
  if (!key) return true;
  return registry.deathCount(key) < maxDeaths;
}

/** The live owner of a scope (undefined when free) — convenience wrapper. */
export function scopeOwner(scope: string, registry: AgentRunRegistry = getAgentRuns()): AgentRun | undefined {
  return registry.liveRunForScope(scope);
}
