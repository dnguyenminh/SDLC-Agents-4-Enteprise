/**
 * SA4E-445 fix #7 — the PUBLIC API of the agent-run registry.
 *
 * The registry CLASS lives in agent-runs-registry.ts (the file budget); this
 * module keeps the public surface (`agent-runs.js` is imported by every
 * caller) plus the process-wide singleton.
 *
 * The registry is the system-owned state of every delegated agent run:
 *   - every spawn OPENS a run (scope + role + attempt + state);
 *   - every terminal transition UPDATES it (finished / dead / cancelled);
 *   - `peer_agents` exposes it so ANY agent can query who owns what.
 *
 * The model NEVER writes this state — the host does (update-then-emit).
 */
import { AgentRunRegistry } from './agent-runs-registry.js';

export { AgentRunRegistry } from './agent-runs-registry.js';

export {
  LIVE_AGENT_STATES,
  deathKindOf,
  normalizeScopeKey,
  type AgentDeathKind,
  type AgentRun,
  type AgentRunFilter,
  type AgentRunState,
} from './agent-run-types.js';

let singleton: AgentRunRegistry | undefined;

/** The process-wide registry (one extension host = one workspace). */
export function getAgentRuns(): AgentRunRegistry {
  if (!singleton) singleton = new AgentRunRegistry();
  return singleton;
}

/** Test hook — drop every run and the singleton itself. */
export function resetAgentRuns(): void {
  singleton?.reset();
  singleton = undefined;
}
