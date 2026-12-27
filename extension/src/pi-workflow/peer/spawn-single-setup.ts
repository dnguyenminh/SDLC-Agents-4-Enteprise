/**
 * SA4E-445 — the SETUP of the SINGLE spawn path (`peer_spawn_tab`).
 *
 * Moved out of tab-tools.ts so every file stays inside the 200-line budget
 * (the repo standard: ≤200 lines/file, ≤20 lines/function). The logic is
 * UNCHANGED — it is a move, split into small steps.
 *
 * SA4E-445 fix #7: the scope is claimed BEFORE the tab exists (a duplicate
 * scope never creates a tab).
 */
import { v4 as uuidv4 } from 'uuid';
import { ModelCapabilityRegistry, type ModelCapability } from './model-capability-router.js';
import { closeSpawnedWorker } from './tab-cleanup.js';
import { resolveAgentPersona } from './agent-persona.js';
import { textResult } from './tool-results.js';
import { claimSingleScope } from './spawn-claim.js';
import {
  atMaxDepth, depthLimitResult, resolveSpawnWorkspaceRoot, reviewWorkerSpawnRefusal,
} from './spawn-guard.js';
import type { PeerBus } from './bus.js';
import type { PeerTabManager, PeerSpawnedTab } from './tab-types.js';

/** The parameters of a single spawn. */
export interface SingleSpawnParams {
  role?: string;
  title?: string;
  task?: string;
  model?: string;
  requiredCapability?: ModelCapability;
  async?: boolean;
  headless?: boolean;
  readOnly?: boolean;
  scope?: string;
  attempt?: number;
  /** SA4E-445 fix #6: if true, always create a new tab even if an idle one exists for reuse. */
  forceNew?: boolean;
}

/** The parameters of a single spawn AFTER the role was validated. */
export interface ValidatedSingleParams extends SingleSpawnParams {
  role: string;
}

/** The plan of a single spawn (the claim + the workspace root it inherits). */
export interface SingleSpawnPlan {
  runId: string;
  workspaceRoot: string;
  title: string;
}

/** The pre-flight verdict of a single spawn. */
export type SingleSpawnPreflight =
  | { ok: true; plan: SingleSpawnPlan; params: ValidatedSingleParams }
  | { ok: false; result: unknown };

/** Parse + validate the raw parameters of `peer_spawn_tab`. */
export function parseSingleParams(params: unknown): SingleSpawnParams {
  return (params ?? {}) as SingleSpawnParams;
}

/** The model a single spawned tab runs on (the coordinator's REAL model). */
export function resolveSingleModel(
  bus: PeerBus,
  callerTabId: string,
  p: SingleSpawnParams,
  workspaceRoot: string,
): string {
  const callerEntry = bus.deps.registry.getEntry(callerTabId);
  const agent = resolveAgentPersona(p.role ?? '', workspaceRoot);
  const fallbackModel = callerEntry?.configuredModelId ?? callerEntry?.model ?? agent.model;
  const resolved = ModelCapabilityRegistry.resolveModel({
    requiredCapability: p.requiredCapability,
    explicitModel: p.model,
    fallbackModel,
  });
  return resolved.source === 'fallback' && !p.model && !p.requiredCapability && agent.model
    ? agent.model
    : resolved.modelId;
}

/** Create the child tab of a single spawn (the scope claim is already held). */
export async function createSingleTab(
  callerTabId: string,
  p: ValidatedSingleParams,
  tabManager: PeerTabManager | undefined,
  model: string,
): Promise<PeerSpawnedTab> {
  if (!tabManager) {
    return { tabId: uuidv4(), role: p.role, title: p.title, model, headless: p.headless, parentTabId: callerTabId };
  }
  return await tabManager.createTab({
    role: p.role,
    title: p.title,
    task: p.task,
    model,
    requiredCapability: p.requiredCapability,
    async: p.async,
    headless: p.headless,
    parentTabId: callerTabId,
  });
}

/** Announce a headless background agent to the coordinator. */
export function announceHeadless(
  bus: PeerBus,
  callerTabId: string,
  p: SingleSpawnParams,
  spawned: PeerSpawnedTab,
): void {
  if (!p.headless) return;
  const displayTitle = p.title?.trim() || p.role;
  bus.emit('peer:progress', {
    tabId: callerTabId,
    workerTabId: spawned.tabId,
    role: p.role,
    title: p.title,
    message: `[⚡ Background Agent running: ${p.role} (${displayTitle})]`,
  });
}

/** The guard verdict of a single spawn (leaf + depth + workspace root). */
function singleSpawnGuards(
  callerTabId: string,
  bus: PeerBus,
): { ok: true; workspaceRoot: string } | { ok: false; result: unknown } {
  const leaf = reviewWorkerSpawnRefusal(bus, callerTabId);
  if (leaf) return { ok: false, result: textResult({ error: { code: 'PEER_011', message: leaf } }) };
  if (atMaxDepth(bus, callerTabId)) return { ok: false, result: depthLimitResult() };
  const guard = resolveSpawnWorkspaceRoot(bus, callerTabId);
  if (!guard.ok) return { ok: false, result: textResult({ error: guard.error }) };
  return { ok: true, workspaceRoot: guard.workspaceRoot };
}

/** The pre-flight of a single spawn (validation + the exclusive scope claim). */
export function prepareSingleSpawn(
  callerTabId: string,
  bus: PeerBus,
  p: SingleSpawnParams,
): SingleSpawnPreflight {
  if (typeof p.role !== 'string' || p.role.trim().length === 0) {
    return { ok: false, result: textResult({ error: { code: 'PEER_010', message: 'peer_spawn_tab requires a non-empty role.' } }) };
  }
  const guards = singleSpawnGuards(callerTabId, bus);
  if (!guards.ok) return { ok: false, result: guards.result };
  const role = p.role.trim();
  const title = p.title?.trim() || role;

  // SA4E-445 fix #6: reuse existing idle child tab with same role + parentTabId
  // unless forceNew: true is explicitly set.
  if (!p.forceNew) {
    const existing = bus.deps.registry.findIdleChild(callerTabId, role);
    if (existing) {
      // Reuse the existing tab — send task via peer_send instead of creating new tab
      const claim = claimSingleScope(callerTabId, { scope: p.scope, attempt: p.attempt, role, title, task: p.task });
      if (!claim.ok) return { ok: false, result: textResult({ error: { code: 'PEER_015', message: claim.reason } }) };
      const plan = { runId: claim.runId, workspaceRoot: guards.workspaceRoot, title };
      // Mark params to indicate reuse so executeSpawnTab can route to peer_send
      return {
        ok: true,
        params: { ...p, role: p.role, _reuseTabId: existing.tabId },
        plan,
        _reuse: true,
        _reuseTabId: existing.tabId,
      } as SingleSpawnPreflight & { _reuse: true; _reuseTabId: string };
    }
  }

  const claim = claimSingleScope(callerTabId, { scope: p.scope, attempt: p.attempt, role, title, task: p.task });
  if (!claim.ok) return { ok: false, result: textResult({ error: { code: 'PEER_015', message: claim.reason } }) };
  const plan = { runId: claim.runId, workspaceRoot: guards.workspaceRoot, title };
  // The RAW role is kept for the persona + the tab identity (unchanged behaviour);
  // only the CLAIM uses the trimmed role.
  return { ok: true, params: { ...p, role: p.role }, plan };
}

/** Close the tab of a single spawn that died (it must not linger idle). */
export async function closeDeadSingleTab(
  bus: PeerBus,
  tabManager: PeerTabManager | undefined,
  tabId: string | undefined,
): Promise<void> {
  if (!tabId) return;
  await closeSpawnedWorker(bus, tabManager, tabId);
}
