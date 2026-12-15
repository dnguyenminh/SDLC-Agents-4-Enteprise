/**
 * SA4E-445 — the SETUP of ONE worker of the blocking parallel spawn.
 *
 * Moved out of tab-tools.ts so every file stays inside the 200-line budget
 * (the repo standard: ≤200 lines/file, ≤20 lines/function).
 */
import { v4 as uuidv4 } from 'uuid';
import { ModelCapabilityRegistry } from './model-capability-router.js';
import { type BriefLlm } from './subagent-prompt.js';
import { closeSpawnedWorker } from './tab-cleanup.js';
import { resolveAgentPersona } from './agent-persona.js';
import { registerSpawnedTab } from './spawn-register.js';
import { registerChildActivity } from './spawn-activity-registration.js';
import { getAgentRuns } from './agent-runs.js';
import { querySessionEvidence } from '../session-host/session-evidence-store.js';
import type { PeerBus } from './bus.js';
import type { PeerTabManager, PeerSpawnedTab } from './tab-types.js';
import type { TurnImage } from '../session-host/types.js';
import type { NormalizedWorker, SpawnWorkerSpec } from './spawn-types.js';

/** The resolved options of the BLOCKING branch of a parallel spawn. */
export interface BlockingSpawnOptions {
  tabManager?: PeerTabManager;
  llm?: BriefLlm;
  /** False = the caller collects the late result itself (the delegation path). */
  collectLate: boolean;
  /** True = one worker at a time (the concurrency limit is ignored). */
  sequential: boolean;
  /** SA4E-445 fix #9: the absolute deadline (epoch ms). Undefined = unlimited. */
  deadlineAt?: number;
  /** SA4E-445: the spawn tool-call id (the activity anchor). */
  toolCallId?: string;
  /** SA4E-454 m3 Bug #3: the delegation round number (progress labels). */
  round?: number;
  /** SA4E-454 m3 Bug #3: live progress label per finished worker. */
  onProgress?: (label: string) => void;
}

/** Everything ONE parallel worker needs from its parent. */
export interface ParallelWorkerContext {
  bus: PeerBus;
  callerTabId: string;
  workspaceRoot: string;
  /** The coordinator's REAL model (the worker inherits it). */
  callerFallback?: string;
  /** The images of the calling turn (passed to the child). */
  images?: TurnImage[];
  llm?: BriefLlm;
  tabManager?: PeerTabManager;
  /** SA4E-445 fix #7: false = the caller collects the late result itself. */
  collectLate: boolean;
  /**
   * SA4E-445 fix #9: the ABSOLUTE deadline of the blocking delegation
   * (epoch ms). Undefined = unlimited. The per-worker wait is capped to it
   * and a worker whose slot starts after it is never spawned.
   */
  deadlineAt?: number;
  /** SA4E-445: the spawn tool-call id (the activity anchor). */
  toolCallId?: string;
  /** SA4E-454 m3 Bug #3: the delegation round number (progress labels). */
  round?: number;
  /** SA4E-454 m3 Bug #3: live progress label per finished worker. */
  onProgress?: (label: string) => void;
}

/** The live state of ONE parallel worker (tab + run + workspace root). */
export interface WorkerSession {
  runId: string;
  scope: string;
  spawned?: PeerSpawnedTab;
  wsRoot?: string;
}

/** Normalize the raw worker fields (role/task are validated before). */
export function normalizeWorker(worker: SpawnWorkerSpec): NormalizedWorker {
  const role = (worker.role ?? '').trim();
  return {
    role,
    task: (worker.task ?? '').trim(),
    title: worker.title?.trim() || role,
    headless: worker.headless === true,
    timeoutMs: worker.timeoutMs,
  };
}

/** The model ONE worker runs on (the coordinator's REAL model). */
export function resolveWorkerModel(
  ctx: ParallelWorkerContext,
  worker: SpawnWorkerSpec,
  w: NormalizedWorker,
): string {
  const agent = resolveAgentPersona(w.role, ctx.workspaceRoot);
  const fallbackModel = ctx.callerFallback ?? agent.model;
  const resolved = ModelCapabilityRegistry.resolveModel({
    requiredCapability: worker.requiredCapability,
    explicitModel: worker.model,
    fallbackModel,
  });
  return resolved.source === 'fallback' && !worker.model && !worker.requiredCapability && agent.model
    ? agent.model
    : resolved.modelId;
}

/** Create the child tab of ONE worker (the scope claim is already held). */
export async function createWorkerTab(
  ctx: ParallelWorkerContext,
  w: NormalizedWorker,
  worker: SpawnWorkerSpec,
  model: string,
): Promise<PeerSpawnedTab> {
  if (!ctx.tabManager) {
    return { tabId: uuidv4(), role: w.role, title: w.title, headless: w.headless, model, parentTabId: ctx.callerTabId, round: ctx.round, isVerifier: worker.isVerifier };
  }
  return await ctx.tabManager.createTab({
    role: w.role, title: w.title, task: w.task, headless: w.headless,
    model, requiredCapability: worker.requiredCapability, parentTabId: ctx.callerTabId,
    // SA4E-454 dot 8.1 Muc 3: round/verifier drive the Left Subagent Rail groups.
    round: ctx.round, isVerifier: worker.isVerifier,
  });
}

/** Announce a headless background agent to the coordinator. */
export function announceHeadless(
  ctx: ParallelWorkerContext,
  w: NormalizedWorker,
  spawned: PeerSpawnedTab,
): void {
  if (!w.headless) return;
  ctx.bus.emit('peer:progress', {
    tabId: ctx.callerTabId,
    workerTabId: spawned.tabId,
    role: w.role,
    title: w.title,
    message: `[⚡ Background Agent running: ${w.role} (${w.title})]`,
  });
}

/** Register the child tab in the peer registry + open its agent run. */
export function registerWorkerTab(
  ctx: ParallelWorkerContext,
  w: NormalizedWorker,
  worker: SpawnWorkerSpec,
  model: string,
  spawned: PeerSpawnedTab,
  session: WorkerSession,
): void {
  getAgentRuns().update(session.runId, { tabId: spawned.tabId, state: 'running' });
  registerSpawnedTab(ctx.bus, ctx.callerTabId, spawned.tabId, ctx.workspaceRoot, {
    role: w.role, title: w.title, model,
    skipPersona: worker.skipPersona, isVerifier: worker.isVerifier, readOnly: worker.readOnly,
  });
  ctx.tabManager?.notifyTabCreated?.(spawned);
  announceHeadless(ctx, w, spawned);
  session.wsRoot = ctx.bus.deps.registry.getEntry(spawned.tabId)?.workspaceRoot;
  // SA4E-445: the worker's actions are counted under the spawn tool call, so
  // the parent can show them LIVE right below that tool block.
  registerChildActivity(ctx.toolCallId, ctx.callerTabId, { tabId: spawned.tabId, role: w.role, title: w.title });
}

/** The evidence ids produced by ONE worker. */
export function collectEvidence(spawned: PeerSpawnedTab, wsRoot: string | undefined): string[] {
  try {
    return querySessionEvidence(spawned.tabId, undefined, wsRoot).map((e) => e.id);
  } catch {
    return [];
  }
}

/** Close a finished worker (a headless one, or one whose dispatch failed). */
export async function closeFinishedWorker(
  ctx: ParallelWorkerContext,
  session: WorkerSession,
): Promise<void> {
  const tabId = session.spawned?.tabId;
  if (!tabId) return;
  await closeSpawnedWorker(ctx.bus, ctx.tabManager, tabId, session.wsRoot);
}
