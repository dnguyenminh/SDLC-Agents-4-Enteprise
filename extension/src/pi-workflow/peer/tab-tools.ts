/**
 * SA4E-369 — Peer tab tools: peer_spawn_tab, peer_close_tab, peer_spawn_parallel.
 *
 * Enables autonomous child tab spawning and context cleanup for agent-to-agent
 * workflows.
 *
 * SA4E-445 — this file is now a thin FACADE: the implementation was split into
 * cohesive modules so every file stays inside the repo standard
 * (≤200 lines/file, ≤20 lines/function). The public API is UNCHANGED — every
 * caller keeps importing from `tab-tools.js`.
 *
 * - spawn-params.ts      — the JSON schemas of the three tools
 * - spawn-types.ts       — the shared worker spec
 * - spawn-single.ts      — the SINGLE spawn path (`peer_spawn_tab`)
 * - spawn-single-setup.ts— the validation + claim + tab creation of the single path
 * - spawn-parallel.ts    — the BLOCKING parallel path (`peer_spawn_parallel`)
 * - spawn-parallel-worker.ts — the flow of ONE parallel worker
 * - spawn-parallel-setup.ts  — the setup of ONE parallel worker
 * - spawn-parallel-results.ts — the result of ONE parallel worker
 * - spawn-close.ts       — the CLOSE path (`peer_close_tab`)
 * - spawn-concurrency.ts — the concurrency limit of a parallel spawn
 * - spawn-claim.ts       — the exclusive ownership scope claim
 * - spawn-late.ts        — the late-result collector of an expired wait
 * - spawn-guard.ts       — the leaf / depth / workspace-root guards
 */
export { buildPeerSpawnTabTool } from './spawn-single.js';
export { buildPeerCloseTabTool } from './spawn-close.js';
export { buildPeerSpawnParallelTool, executeSpawnParallel } from './spawn-parallel.js';
export { resolveConcurrencyLimit } from './spawn-concurrency.js';
export { atMaxDepth } from './spawn-guard.js';
export {
  resolveAgentPersona,
  extractPersonaBody,
  parsePersonaFromContent,
  type AgentPersonaInfo,
} from './agent-persona.js';
export { SpawnTabParams, CloseTabParams, SpawnParallelParams } from './spawn-params.js';
