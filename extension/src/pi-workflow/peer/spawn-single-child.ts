/**
 * SA4E-445 — the CHILD half of the SINGLE spawn path (`peer_spawn_tab`).
 *
 * Split out of `spawn-single.ts` so every file stays inside the 200-line
 * budget and every function inside the 20-line budget (the repo standard).
 * The logic is UNCHANGED — it is a move.
 *
 * Two responsibilities live here:
 *   1. `registerSingleTab` — the child enters the peer registry + the parent
 *      is told about it (the live activity block);
 *   2. `dispatchSingleTask` — the brief is persisted (KB + disk) and only the
 *      claim-check POINTER travels through the bus (SA4E-445 Z5 + AA2).
 */
import { generateSubagentBrief, type BriefLlm } from './subagent-prompt.js';
import { claimWorkerTask, buildWireTaskPointer } from './spawn-task-claim.js';
import { getAgentRuns } from './agent-runs.js';
import { dispatchSpawnTask } from './spawn-dispatch.js';
import { registerSpawnedTab } from './spawn-register.js';
import { registerChildActivity } from './spawn-activity-registration.js';
import { announceHeadless, type SingleSpawnPlan, type ValidatedSingleParams } from './spawn-single-setup.js';
import type { PeerBus } from './bus.js';
import type { PeerTabManager, PeerSpawnedTab } from './tab-types.js';
import type { SendResult } from './types.js';

/** Register the child tab in the peer registry + announce a headless worker. */
export function registerSingleTab(
  bus: PeerBus,
  callerTabId: string,
  p: ValidatedSingleParams,
  tabManager: PeerTabManager | undefined,
  spawned: PeerSpawnedTab,
  plan: SingleSpawnPlan,
  model: string,
  toolCallId?: string,
): void {
  getAgentRuns().update(plan.runId, { tabId: spawned.tabId, state: 'running' });
  registerSpawnedTab(bus, callerTabId, spawned.tabId, plan.workspaceRoot, { role: p.role, title: p.title, model, readOnly: p.readOnly });
  tabManager?.notifyTabCreated?.(spawned);
  announceHeadless(bus, callerTabId, p, spawned);
  // SA4E-445: the child's actions are counted under the spawn tool call, so
  // the parent can show them LIVE right below that tool block.
  registerChildActivity(toolCallId, callerTabId, { tabId: spawned.tabId, role: p.role ?? '', title: p.title });
}

/** The brief of the child task (the LLM-written one when a brief LLM is wired). */
async function briefOf(
  llm: BriefLlm | undefined, p: ValidatedSingleParams,
): Promise<string> {
  return (p.task ? await generateSubagentBrief(llm, { role: p.role, task: p.task }) : p.task) ?? '';
}

/** The claim-check ref of the child brief (persisted in the KB + on disk). */
async function claimBrief(
  callerTabId: string, p: ValidatedSingleParams, spawned: PeerSpawnedTab, plan: SingleSpawnPlan, brief: string,
) {
  return claimWorkerTask({
    parentTabId: callerTabId,
    workerTabId: spawned.tabId,
    runId: plan.runId,
    role: p.role,
    scope: p.scope ?? plan.title,
    round: 1,
    workspaceRoot: plan.workspaceRoot,
    brief,
  });
}

/** Build the brief of the child task + dispatch it to the child tab. */
export async function dispatchSingleTask(
  bus: PeerBus,
  callerTabId: string,
  p: ValidatedSingleParams,
  llm: BriefLlm | undefined,
  spawned: PeerSpawnedTab,
  plan: SingleSpawnPlan,
): Promise<{ result: SendResult | undefined; taskKbId: number | null }> {
  const brief = await briefOf(llm, p);
  // SA4E-445 Z5: the brief is persisted (KB + disk) and only the POINTER
  // travels through the bus — the child's user #1 is hydrated by the host.
  const ref = await claimBrief(callerTabId, p, spawned, plan, brief);
  // SA4E-445 AA2: the wire message is the claim-check POINTER — the FULL
  // brief blew PEER_010 (16K limit) and killed the child at 0 ms.
  const wireMsg = buildWireTaskPointer({ role: p.role, scope: p.scope ?? plan.title, round: 1 }, ref);
  const result = await dispatchSpawnTask(bus, callerTabId, spawned.tabId, wireMsg, p.async, {
    taskKbId: ref.taskKbId,
    ...(ref.localTaskPath ? { localTaskPath: ref.localTaskPath } : {}),
    uiPreview: brief,
  });
  return { result, taskKbId: ref.taskKbId };
}
