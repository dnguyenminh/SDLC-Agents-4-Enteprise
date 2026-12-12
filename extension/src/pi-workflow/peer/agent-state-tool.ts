/**
 * SA4E-445 fix #7 — the `peer_agents` tool: queryable state of every
 * delegated agent run.
 *
 * The user requirement: "Each agent must have a state that other agents can
 * query." `peer_list` shows TABS (idle/busy) — it cannot answer "who owns
 * backend/src right now?" or "did my scope already die twice?". This tool
 * answers both:
 *
 *   - state per run (spawning / running / finished / dead / cancelled);
 *   - the ownership scope + attempt number (1 = first run, 2 = recreate);
 *   - how many files the run already covered (so a retry does NOT re-read);
 *   - the live owner of a scope (the duplicate-prevention source of truth).
 */
import { Type } from 'typebox';
import { getAgentRuns, LIVE_AGENT_STATES, type AgentRun } from './agent-runs.js';
import { textResult } from './tool-results.js';
import type { PeerToolDefinition } from './tools.js';

/** One queryable row (flat, cheap for a 16K window). */
export interface AgentStateRow {
  tabId: string;
  /**
   * SA4E-445 A6 — the peer TASK id of the run. The coordinator used to pass
   * the tab id to peer_wait / peer_status and got PEER_008 "Unknown peer task".
   */
  taskId?: string;
  role: string;
  scope: string;
  title: string;
  state: string;
  round: number;
  attempt: number;
  filesCovered: number;
  alive: boolean;
  startedAt: string;
  durationSec: number;
  deathKind?: string;
  error?: string;
}

/** Flatten a run into a row (no raw paths — SEC-04 keeps messages safe). */
export function toAgentStateRow(run: AgentRun): AgentStateRow {
  const started = Date.parse(run.startedAt);
  const ended = run.endedAt ? Date.parse(run.endedAt) : Date.now();
  return {
    tabId: run.tabId,
    ...(run.taskId ? { taskId: run.taskId } : {}),
    role: run.role,
    scope: run.scope,
    title: run.title,
    state: run.state,
    round: run.round,
    attempt: run.attempt,
    filesCovered: run.filesCovered.length,
    alive: LIVE_AGENT_STATES.has(run.state),
    startedAt: run.startedAt,
    durationSec: Number.isFinite(started) ? Math.max(0, Math.round((ended - started) / 1000)) : 0,
    ...(run.deathKind ? { deathKind: run.deathKind } : {}),
    ...(run.error ? { error: run.error.slice(0, 200) } : {}),
  };
}

/** Build the payload of the `peer_agents` query. */
function buildAgentStatePayload(callerTabId: string, params: unknown): unknown {
  const p = (params ?? {}) as { scope?: string; all?: boolean };
  const registry = getAgentRuns();
  const filter = p.all
    ? (p.scope ? { scope: p.scope } : {})
    : { parentTabId: callerTabId, ...(p.scope ? { scope: p.scope } : {}) };
  const runs = registry.list(filter);
  const owners = runs.filter((run) => LIVE_AGENT_STATES.has(run.state));
  return {
    callerTabId,
    count: runs.length,
    alive: owners.length,
    agents: runs.map(toAgentStateRow),
    hint:
      'Spawn a worker only for a scope that has NO live owner. ' +
      'For a scope with a live owner: wait for it (peer_wait / the automatic late-result notice).',
  };
}

/** The `peer_agents` description (the model reads it before spawning). */
const AGENT_STATE_DESCRIPTION =
  'Show the state of every delegated agent run: which scope it owns, whether it is alive, ' +
  'which attempt it is, how many files it already covered and why it died. ' +
  'Use it BEFORE spawning a worker to avoid duplicating a scope that is already being reviewed.';

/** The `peer_agents` usage rules (injected into the system prompt). */
const AGENT_STATE_GUIDELINES = [
  'Call peer_agents BEFORE peer_spawn_* — if a scope is already owned by a live agent, WAIT for it instead of spawning a duplicate.',
  'A run with state=running and alive=true is STILL WORKING — never re-spawn its scope.',
  'A run with state=dead was recreated once already (attempt=2). If it died again, the scope is abandoned as a GAP.',
];

/** Build the `peer_agents` tool for one calling tab. */
export function buildAgentStateTool(callerTabId: string): PeerToolDefinition {
  return {
    name: 'peer_agents',
    label: 'Agent states',
    description: AGENT_STATE_DESCRIPTION,
    parameters: Type.Object({
      scope: Type.Optional(Type.String({ description: 'Only runs owning this scope.' })),
      all: Type.Optional(Type.Boolean({ description: 'Include runs of other coordinators (default: own runs only).' })),
    }),
    promptSnippet: 'Query the state of the delegated agents and their scopes',
    promptGuidelines: AGENT_STATE_GUIDELINES,
    execute: async (_id: string, params: unknown) => textResult(buildAgentStatePayload(callerTabId, params)),
  };
}
