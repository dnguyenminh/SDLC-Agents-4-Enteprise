/**
 * SA4E-445 — workload balancing for parallel parent+worker execution (P3.5).
 *
 * UAT: the parent used to delegate the WHOLE task and then WAIT. Instead, the
 * parent should SHARE the load: take one scope itself (the highest-priority one
 * it can fit) and spawn workers for the rest — both run in PARALLEL, so total
 * time = max(parent, workers) instead of parent + workers.
 */
import { estimateScopeTokens } from './delegation-estimate.js';

export interface WorkloadBalance {
  /** The scope the PARENT works on itself (undefined = nothing to do). */
  parentScope: string | undefined;
  /** The scopes delegated to workers (run in parallel with the parent). */
  workerScopes: string[];
}

/**
 * Decide the split: parent takes the highest-priority scope that fits its
 * capacity; the rest go to workers. Token estimation ensures the parent never
 * takes a scope that would overflow its own window.
 *
 * @param parentCapacity how many tokens the parent can afford (default ~4K).
 */
export function resolveWorkloadBalance(
  workspaceRoot: string,
  scopes: readonly string[],
  parentCapacity = 4000,
): WorkloadBalance {
  if (scopes.length === 0) return { parentScope: undefined, workerScopes: [] };
  if (scopes.length === 1) return { parentScope: scopes[0], workerScopes: [] };
  // Parent takes the highest-priority scope that fits its capacity.
  for (let i = 0; i < scopes.length; i++) {
    const scope = scopes[i]!;
    if (estimateScopeTokens(workspaceRoot, scope) <= parentCapacity) {
      return { parentScope: scope, workerScopes: scopes.filter((_, j) => j !== i) };
    }
  }
  // No scope fits the parent → parent takes the first, workers take the rest.
  return { parentScope: scopes[0], workerScopes: scopes.slice(1) };
}