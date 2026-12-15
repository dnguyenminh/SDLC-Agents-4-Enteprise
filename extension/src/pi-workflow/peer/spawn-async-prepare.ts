/**
 * SA4E-445 fix #7 — the ASYNC worker PREPARATION (tab + brief + pending send).
 *
 * Extracted from spawn-async-worker.ts (fix #7) so every file stays inside the
 * 200-line budget. Everything in here runs AFTER the scope claim: the caller
 * owns the claim, this module owns the tab + the brief.
 *
 * The failure contract is the reason this module is separate: a throw here
 * (tab creation, brief generation, dispatch) happens AFTER the claim, so the
 * caller MUST release the claim — otherwise the scope stays locked forever.
 */
import { v4 as uuidv4 } from 'uuid';
import { ModelCapabilityRegistry } from './model-capability-router.js';
import { generateSubagentBrief, type BriefLlm } from './subagent-prompt.js';
import { resolveAgentPersona } from './agent-persona.js';
import { registerSpawnedTab } from './spawn-register.js';
import { registerChildActivity } from './spawn-activity-registration.js';
import { getAgentRuns } from './agent-runs.js';
import { claimWorkerTask, buildWireTaskPointer } from './spawn-task-claim.js';
import type { AsyncWorkerContext, AsyncWorkerSpec, PendingAsyncSend } from './spawn-async-types.js';
import type { PeerBus } from './bus.js';
import type { PeerTabManager } from './tab-types.js';

/** Resolve the model a worker must run on (the coordinator's REAL model). */
export function resolveWorkerModel(spec: AsyncWorkerSpec, workspaceRoot: string, callerFallback?: string): string {
  const agent = resolveAgentPersona(spec.role?.trim() ?? '', workspaceRoot);
  const resolved = ModelCapabilityRegistry.resolveModel({
    requiredCapability: spec.requiredCapability,
    explicitModel: spec.model,
    fallbackModel: callerFallback ?? agent.model,
  });
  if (resolved.source === 'fallback' && !spec.model && !spec.requiredCapability && agent.model) return agent.model;
  return resolved.modelId;
}

/** Create the worker tab (real tab manager or a bare id in degraded mode). */
async function createWorkerTab(
  spec: AsyncWorkerSpec,
  role: string,
  title: string,
  task: string,
  model: string,
  headless: boolean,
  callerTabId: string,
  tabManager?: PeerTabManager,
): Promise<{ tabId: string }> {
  return tabManager
    ? await tabManager.createTab({
        role, title, task, headless, model,
        requiredCapability: spec.requiredCapability,
        parentTabId: callerTabId,
        // SA4E-454 dot 8.1 Muc 3: round/verifier drive the Left Subagent Rail groups.
        round: spec.round, isVerifier: spec.isVerifier,
      })
    : { tabId: uuidv4() };
}

/** Create the worker tab + register it (the scope claim is already held). */
export async function openAsyncWorkerTab(
  worker: AsyncWorkerSpec,
  bus: PeerBus,
  ctx: AsyncWorkerContext,
  tabManager: PeerTabManager | undefined,
): Promise<string> {
  const role = worker.role?.trim() ?? '';
  const task = worker.task?.trim() ?? '';
  const title = worker.title?.trim() || role;
  const spawned = await createWorkerTab(worker, role, title, task, ctx.model, worker.headless === true, ctx.callerTabId, tabManager);
  registerSpawnedTab(bus, ctx.callerTabId, spawned.tabId, ctx.workspaceRoot, { role, title, model: ctx.model, skipPersona: worker.skipPersona, isVerifier: worker.isVerifier, readOnly: worker.readOnly });
  tabManager?.notifyTabCreated?.({ tabId: spawned.tabId, role, title, headless: worker.headless === true, model: ctx.model, parentTabId: ctx.callerTabId, round: worker.round, isVerifier: worker.isVerifier });
  // SA4E-445: the worker's actions are counted under the spawn tool call, so
  // the parent can show them LIVE right below that tool block.
  registerChildActivity(ctx.toolCallId, ctx.callerTabId, { tabId: spawned.tabId, role, title });
  return spawned.tabId;
}

/** Build the pending-send descriptor of ONE claimed worker. */
export function toPendingSend(
  tabId: string,
  brief: string,
  worker: AsyncWorkerSpec,
  role: string,
  title: string,
  runId: string,
  taskRef?: { taskKbId?: number | null; localTaskPath?: string; wireMessage?: string },
): PendingAsyncSend {
  return {
    tabId, brief, timeoutMs: worker.timeoutMs, role, title,
    round: worker.round, isVerifier: worker.isVerifier, runId,
    ...(taskRef?.taskKbId !== undefined ? { taskKbId: taskRef.taskKbId } : {}),
    ...(taskRef?.localTaskPath ? { localTaskPath: taskRef.localTaskPath } : {}),
    ...(taskRef?.wireMessage ? { wireMessage: taskRef.wireMessage } : {}),
  };
}

/** Create the tab + the brief of ONE claimed worker (the claim is already held). */
export async function prepareAsyncWorker(
  worker: AsyncWorkerSpec, bus: PeerBus,
  ctx: AsyncWorkerContext,
  tabManager: PeerTabManager | undefined, llm: BriefLlm | undefined,
  role: string, task: string, runId: string,
): Promise<{ tabId: string; brief: string; taskRef: { taskKbId?: number | null; localTaskPath?: string; wireMessage?: string } }> {
  const tabId = await openAsyncWorkerTab(worker, bus, ctx, tabManager);
  getAgentRuns().update(runId, { tabId, state: 'running' });
  const brief = task ? await generateSubagentBrief(llm, { role, task }) : task;
  // SA4E-445 Z5: the brief is persisted (KB + disk) and only the POINTER
  // travels through the bus — the child's user #1 is hydrated by the host.
  const ref = await claimWorkerTask({
    parentTabId: ctx.callerTabId,
    workerTabId: tabId,
    runId,
    role,
    scope: worker.title?.trim() || role,
    round: worker.round ?? 1,
    workspaceRoot: ctx.workspaceRoot,
    brief,
  });
  const wireMessage = buildWireTaskPointer({ role, scope: worker.title?.trim() || role, round: worker.round ?? 1 }, ref);
  return { tabId, brief, taskRef: { taskKbId: ref.taskKbId, ...(ref.localTaskPath ? { localTaskPath: ref.localTaskPath } : {}), wireMessage } };
}
