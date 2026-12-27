/**
 * SA4E-445 — the SINGLE spawn path (`peer_spawn_tab`).
 *
 * Moved out of tab-tools.ts so every file stays inside the 200-line budget
 * (the repo standard: ≤200 lines/file, ≤20 lines/function). The logic is
 * UNCHANGED — it is a move, split into small steps.
 *
 * SA4E-445 fix #7: the scope is claimed BEFORE the tab exists (a duplicate
 * scope never creates a tab), the claim is released on every failure path and
 * a late worker (blocking wait expired) keeps the scope owned until it ends.
 */
import { compactPeerToolReply } from './peer-reply-compaction.js';
import { getAgentRuns, deathKindOf } from './agent-runs.js';
import { textResult, envelopeOf } from './tool-results.js';
import { collectLateSingleSpawn } from './spawn-late.js';
import { dispatchSingleTask, registerSingleTab } from './spawn-single-child.js';
import { SpawnTabParams } from './spawn-params.js';
import { runningSinglePayload, spawnedSingleResult } from './spawn-single-results.js';
import {
  closeDeadSingleTab, createSingleTab, parseSingleParams,
  prepareSingleSpawn, resolveSingleModel,
  type SingleSpawnParams, type SingleSpawnPlan, type ValidatedSingleParams,
} from './spawn-single-setup.js';
import type { BriefLlm } from './subagent-prompt.js';
import type { PeerBus } from './bus.js';
import type { PeerToolDefinition } from './tools.js';
import type { PeerTabManager, PeerSpawnedTab } from './tab-types.js';
import type { SendResult } from './types.js';

/** The result of a single spawn whose blocking wait expired (the child lives). */
function runningSingleResult(
  bus: PeerBus,
  callerTabId: string,
  p: SingleSpawnParams,
  tabManager: PeerTabManager | undefined,
  spawned: PeerSpawnedTab,
  taskId: string,
  plan: SingleSpawnPlan,
): unknown {
  // SA4E-445 fix #7: the scope stays owned by the live child...
  getAgentRuns().update(plan.runId, { taskId, state: 'running' });
  // ...and the late collector closes the run when the reply lands — otherwise
  // the scope stays owned FOREVER.
  collectLateSingleSpawn(bus, callerTabId, plan.workspaceRoot, spawned.tabId, taskId, p.role ?? '', plan.title, p.headless === true, tabManager, plan.runId);
  return textResult(runningSinglePayload(p, spawned, taskId, plan.runId));
}

/** The live state of ONE single spawn (the failure path closes its tab). */
interface SingleSpawnSession {
  tabId?: string;
  /** SA4E-445: the spawn tool-call id (the anchor of the activity block). */
  toolCallId?: string;
}

/**
 * SA4E-445 AA4 — the reply of a manual `peer_spawn_tab`.
 *
 * A reply that does not fit into the caller's context is claim-checked: the
 * full text goes to the KB + the UI, the caller gets the compact pointer.
 */
async function compactSingleReply(
  bus: PeerBus,
  callerTabId: string,
  workerTabId: string,
  p: ValidatedSingleParams,
  taskResult: SendResult | undefined,
): Promise<unknown> {
  const reply = taskResult?.reply;
  if (typeof reply !== 'string' || reply.length === 0) return undefined;
  const pointer = await compactPeerToolReply({
    callerTabId,
    workspaceRoot: bus.deps.registry.getEntry(callerTabId)?.workspaceRoot ?? '',
    targetTabId: workerTabId,
    role: p.role ?? 'agent',
    title: p.title ?? p.role ?? 'agent',
    reply,
    bus,
  });
  return pointer ?? undefined;
}

/** Dispatch the task + build the terminal result of ONE single spawn. */
async function finishSingleSpawn(
  bus: PeerBus,
  callerTabId: string,
  p: ValidatedSingleParams,
  tabManager: PeerTabManager | undefined,
  llm: BriefLlm | undefined,
  spawned: PeerSpawnedTab,
  plan: SingleSpawnPlan,
): Promise<unknown> {
  const dispatched = await dispatchSingleTask(bus, callerTabId, p, llm, spawned, plan);
  const taskResult = dispatched.result;
  if (taskResult?.error?.code === 'PEER_006') {
    return runningSingleResult(bus, callerTabId, p, tabManager, spawned, taskResult.taskId, plan);
  }
  // SA4E-445 fix #7: the single spawn reached a terminal state — the scope is
  // free again and `peer_agents` shows it as finished.
  getAgentRuns().markFinished(plan.runId);
  // SA4E-445 AA4: a LARGE reply is claim-checked (the full text goes to the
  // KB + the UI; the caller gets the compact pointer).
  const reply = await compactSingleReply(bus, callerTabId, spawned.tabId, p, taskResult);
  return spawnedSingleResult(p, spawned, taskResult, plan.runId, dispatched.taskKbId, reply);
}

/** Spawn + dispatch ONE child tab (the claim is already held). */
async function runSingleSpawn(
  callerTabId: string,
  bus: PeerBus,
  p: ValidatedSingleParams,
  tabManager: PeerTabManager | undefined,
  llm: BriefLlm | undefined,
  plan: SingleSpawnPlan,
  session: SingleSpawnSession,
): Promise<unknown> {
  const model = resolveSingleModel(bus, callerTabId, p, plan.workspaceRoot);
  const spawned = await createSingleTab(callerTabId, p, tabManager, model);
  session.tabId = spawned.tabId;
  registerSingleTab(bus, callerTabId, p, tabManager, spawned, plan, model, session.toolCallId);
  return await finishSingleSpawn(bus, callerTabId, p, tabManager, llm, spawned, plan);
}

/** The single spawn died — record the death + close its tab (if any). */
async function deadSingleSpawn(
  bus: PeerBus,
  tabManager: PeerTabManager | undefined,
  plan: SingleSpawnPlan,
  session: SingleSpawnSession,
  err: unknown,
): Promise<unknown> {
  const tabId = session.tabId ?? getAgentRuns().get(plan.runId)?.tabId;
  const message = err instanceof Error ? err.message : String(err);
  // SA4E-445 AA2: the REAL death is recorded FIRST — the tab teardown writes
  // `dead: "tab closed"` and `markDead` is idempotent, so closing first
  // swallowed the true error (PEER_010) and the parent saw "tab closed".
  getAgentRuns().markDead(plan.runId, deathKindOf(message), message);
  await closeDeadSingleTab(bus, tabManager, tabId);
  return textResult(envelopeOf(err));
}

/** `peer_spawn_tab` — spawn ONE isolated child tab and optionally dispatch a task. */
export async function executeSpawnTab(
  callerTabId: string,
  bus: PeerBus,
  params: unknown,
  tabManager?: PeerTabManager,
  llm?: BriefLlm,
  toolCallId?: string,
): Promise<unknown> {
  const p = parseSingleParams(params);
  const pre = prepareSingleSpawn(callerTabId, bus, p);
  if (!pre.ok) return pre.result;

  // SA4E-445 fix #6: handle tab reuse
  const reuseParams = pre as any;
  if (reuseParams._reuse && reuseParams._reuseTabId) {
    const reuseTabId = reuseParams._reuseTabId;
    // Send the task to the existing tab via peer_send (blocking mode)
    if (p.task) {
      const result = await bus.send(callerTabId, reuseTabId, p.task, 'blocking', 'agent');
      if (result.error) return textResult({ error: result.error });
      return textResult({ reused: true, tabId: reuseTabId, reply: result.reply });
    }
    return textResult({ reused: true, tabId: reuseTabId, message: 'Idle tab reused (no task dispatched)' });
  }

  const session: SingleSpawnSession = { toolCallId };
  try {
    return await runSingleSpawn(callerTabId, bus, pre.params, tabManager, llm, pre.plan, session);
  } catch (err) {
    return deadSingleSpawn(bus, tabManager, pre.plan, session, err);
  }
}

/** The `peer_spawn_tab` tool definition. */
export function buildPeerSpawnTabTool(
  callerTabId: string,
  bus: PeerBus,
  tabManager?: PeerTabManager,
  llm?: BriefLlm,
): PeerToolDefinition {
  return {
    name: 'peer_spawn_tab',
    label: 'Peer spawn tab',
    description: 'Spawn a new isolated child chat tab for a specific sub-agent role and optionally dispatch a task to it.',
    parameters: SpawnTabParams,
    promptSnippet: 'Spawn a child tab for a sub-agent role',
    promptGuidelines: [
      'Use peer_spawn_tab to isolate context for specialized roles (dev-agent, qa-agent, sa-agent, ba-agent).',
      'Provide title and role to configure the sub-agent persona in the new tab.',
      'Optionally supply a task to immediately dispatch work to the spawned tab.',
    ],
    execute: async (id: string, params: unknown) => executeSpawnTab(callerTabId, bus, params, tabManager, llm, id),
  };
}
