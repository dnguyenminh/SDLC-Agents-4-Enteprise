/**
 * SA4E-416, SA4E-423, SA4E-425 (Wave 6A) — Engine Run Lifecycle & SSE/Resume
 * wiring for PiWorkflowAdapter and ChatPanelProvider.
 *
 * Fail-open: when `engineSessionConfig` or `runId` is absent/offline, every
 * lifecycle method is a fast no-op and never interrupts a chat turn.
 */

import type { ChatExtToWebviewMessage, AutopilotMode } from '../../chat-panel/message-protocol';
import type { ToolApprovalGate } from '../../chat/engine/ToolApprovalGate';
import {
  addEngineStep,
  finishEngineRun,
  saveEnginePlan,
  updateEngineStep,
  type EngineRunFinalStatus,
} from '../../pi-agent/engine-run-client.js';
import {
  resumeEngineRun,
  type EngineResumePayload,
  type EngineSessionClientConfig,
} from '../../pi-agent/engine-session-client.js';
import type { EngineSseEvent } from '../../pi-agent/engine-sse-client.js';
import type { PatchApprovalGate } from '../../pi-agent/engine-patch-bridge.js';

export interface EngineLifecycleDeps {
  engineSessionConfig?: EngineSessionClientConfig;
  onEvent: (msg: ChatExtToWebviewMessage) => void;
  approvalGate: ToolApprovalGate;
  getMode: () => AutopilotMode;
}

export interface TurnStepHandle { runId: string; stepId?: string; }

export interface HostEngineCallbacks {
  onEngineEvent: (evt: EngineSseEvent) => void;
  onEngineResync: (payload: EngineResumePayload) => void;
  patchApprovalGate: PatchApprovalGate;
}

function formatEngineEventLabel(evt: EngineSseEvent): string {
  const data = (evt.data && typeof evt.data === 'object' ? evt.data : {}) as Record<string, unknown>;
  const detail = typeof data.filePath === 'string'
    ? `: ${data.filePath}`
    : typeof data.status === 'string'
      ? `: ${data.status}`
      : '';
  return `Engine ${evt.event}${detail}`;
}

function formatResumeLabel(summary: Record<string, unknown>): string {
  const status = typeof summary.runStatus === 'string' ? summary.runStatus : 'RESUMED';
  return `Engine run resynced (${status})`;
}

/** Coordinates /plans, /steps, /finish, SSE forwarding, patch approval, and resume. */
export class EngineRunLifecycleTracker {
  private readonly activeRunIds = new Map<string, string>();
  private readonly planIds = new Map<string, string>();
  private readonly stepCounters = new Map<string, number>();

  constructor(private readonly deps: EngineLifecycleDeps) {}

  /** Track a runId associated with a tab/thread; notifies UI/persistence on change. */
  trackRun(tabId: string, runId: string | undefined): void {
    const cleanRun = runId?.trim();
    if (!tabId || !cleanRun) return;
    const changed = this.activeRunIds.get(tabId) !== cleanRun;
    this.activeRunIds.set(tabId, cleanRun);
    if (changed) {
      this.deps.onEvent({ type: 'chat:engineEvent', id: 0, event: 'RUN_PINNED', runId: cleanRun, data: { runId: cleanRun }, originTabId: tabId });
    }
  }

  getTrackedRunId(tabId: string): string | undefined {
    return this.activeRunIds.get(tabId);
  }

  /** Build SSE, resync, and staged-patch approval callbacks for `ensureSessionHost`. */
  buildHostCallbacks(tabId: string): HostEngineCallbacks {
    return {
      onEngineEvent: (evt) => this.emitEngineEvent(tabId, evt),
      onEngineResync: (payload) => this.emitEngineResync(tabId, this.activeRunIds.get(tabId), payload),
      patchApprovalGate: this.createPatchApprovalGate(tabId),
    };
  }

  /** Record plan (once per run) + add a step at turn start (strict fail-open). */
  async beginTurn(tabId: string, runId: string | undefined, objective: string): Promise<TurnStepHandle | undefined> {
    const cfg = this.deps.engineSessionConfig;
    if (!cfg?.baseUrl?.trim() || !runId?.trim()) return undefined;
    this.trackRun(tabId, runId);
    const trimmedObj = objective.trim().slice(0, 500) || 'Chat turn';
    let planId = this.planIds.get(runId);
    if (!planId) {
      const saved = await saveEnginePlan(cfg, runId, { objective: trimmedObj });
      if (saved?.planId) { planId = saved.planId; this.planIds.set(runId, planId); }
    }
    const stepIndex = this.stepCounters.get(runId) ?? 0;
    this.stepCounters.set(runId, stepIndex + 1);
    const step = await addEngineStep(cfg, runId, {
      title: trimmedObj.slice(0, 120),
      stepIndex,
      planId,
      inputRef: trimmedObj.slice(0, 200),
    });
    return { runId, stepId: step?.stepId };
  }

  /** Mark the turn's step DONE or FAILED (strict fail-open). */
  async endTurn(handle: TurnStepHandle | undefined, status: 'DONE' | 'FAILED', outputRef?: string): Promise<void> {
    const cfg = this.deps.engineSessionConfig;
    if (!cfg?.baseUrl?.trim() || !handle?.runId || !handle.stepId) return;
    await updateEngineStep(cfg, handle.runId, handle.stepId, { status, outputRef: outputRef?.slice(0, 200) });
  }

  /** Finish one tab's active engine run (fail-open). */
  async finishTabRun(tabId: string, status: EngineRunFinalStatus, reason?: string): Promise<void> {
    const runId = this.activeRunIds.get(tabId);
    if (!runId) return;
    this.activeRunIds.delete(tabId);
    const cfg = this.deps.engineSessionConfig;
    if (cfg?.baseUrl?.trim()) await finishEngineRun(cfg, runId, { status, reason });
  }

  /** Finish all tracked engine runs (called on adapter dispose, fail-open). */
  async finishAllRuns(status: EngineRunFinalStatus = 'COMPLETED', reason?: string): Promise<void> {
    const entries = [...this.activeRunIds.entries()];
    this.activeRunIds.clear();
    const cfg = this.deps.engineSessionConfig;
    if (!cfg?.baseUrl?.trim()) return;
    await Promise.allSettled(entries.map(([, runId]) => finishEngineRun(cfg, runId, { status, reason })));
  }

  /** Resume a durable engine run for a thread and emit its ResumeSummary to the UI. */
  async resumeEngineRunForThread(threadId: string, runId?: string): Promise<EngineResumePayload | undefined> {
    const cfg = this.deps.engineSessionConfig;
    const targetRunId = runId?.trim() || this.activeRunIds.get(threadId);
    if (!cfg?.baseUrl?.trim() || !targetRunId) return undefined;
    const payload = await resumeEngineRun(cfg, targetRunId);
    if (!payload) return undefined;
    this.trackRun(threadId, targetRunId);
    this.emitEngineResync(threadId, targetRunId, payload);
    return payload;
  }

  private emitEngineEvent(tabId: string, evt: EngineSseEvent): void {
    const runId = this.activeRunIds.get(tabId);
    this.deps.onEvent({ type: 'chat:engineEvent', id: evt.id, event: evt.event, data: evt.data, runId, originTabId: tabId });
    // SA4E-445: STEP_STATUS with status DONE = the turn's step is finished —
    // treat it as working:false (else the bar is stuck "Engine STEP_STATUS: DONE").
    const data = (evt.data && typeof evt.data === 'object' ? evt.data : {}) as Record<string, unknown>;
    const stepDone = evt.event === 'STEP_STATUS' && data.status === 'DONE';
    const working = evt.event !== 'RUN_FINISHED' && !stepDone;
    this.deps.onEvent({ type: 'chat:workingStatus', working, label: formatEngineEventLabel(evt), tabId });
  }

  private emitEngineResync(tabId: string, runId: string | undefined, payload: EngineResumePayload): void {
    this.deps.onEvent({ type: 'chat:engineResync', runId, summary: payload.summary, state: payload.state, originTabId: tabId });
    this.deps.onEvent({ type: 'chat:workingStatus', working: false, label: formatResumeLabel(payload.summary), tabId });
  }

  private createPatchApprovalGate(tabId: string): PatchApprovalGate {
    return async (staged) => {
      if (this.deps.getMode() === 'autopilot') return { decision: 'APPROVED', decidedBy: 'autopilot' };
      const pending = this.deps.approvalGate.requestApproval(staged.approvalId);
      this.deps.onEvent({ type: 'chat:toolApprovalPending', toolId: staged.approvalId, toolName: `patch:${staged.filePath}`, originTabId: tabId });
      const res = (await pending) as { decision?: string; reason?: string };
      return res?.decision === 'approve' ? { decision: 'APPROVED' } : { decision: 'REJECTED', reason: res?.reason ?? 'Rejected by user' };
    };
  }
}
