/**
 * MessageHandler — shared handler context + the history/ready/agent/approval
 * helpers, split out of message-handler.ts (SA4E-454 m3 size limits).
 */
import * as vscode from "vscode";
import { debugLog } from "../../debug-logger";
import type { PiWorkflowAdapter } from "../../pi-workflow";
import type { AutopilotMode, ChatExtToWebviewMessage } from "../message-protocol";
import type { ContextUsageTracker } from "../context-usage-tracker";
import type { CountedFlags } from "../chat-panel-provider/counted-flags";
import type { TurnSteerBuffer } from "../turn-steer-buffer";
import type { TurnQueueManager } from "../turn-queue-manager";
import { tryResolvePeerApproval } from "../peer-approval-bridge";
import { tryResolveSandboxApproval } from "../sandbox-approval-bridge";
import { getThinkingCapChars } from "../../config/harness-settings";
import { listDurableJobs, onDurableJobsChanged } from "../../pi-workflow/jobs/durable-job-registry";

/** The MessageHandler surface the extracted handlers need. */
export interface HandlerCtx {
  getEngine: () => PiWorkflowAdapter;
  sendToWebview: (msg: ChatExtToWebviewMessage) => void;
  workspaceRoot: string;
  /** SA4E-454 m3 review P1: Clear Chat / tab close reset the usage gauge. */
  getTracker?: () => ContextUsageTracker;
  getFlags?: () => CountedFlags;
  getCurrentModel: () => string;
  getCurrentMode: () => AutopilotMode;
  setCurrentModel: (m: string) => void;
  setCurrentMode: (m: AutopilotMode) => void;
  onPickContext?: (contextType: string) => void;
  onPickAttachment?: () => void;
  onApplyCode?: (code: string, filePath?: string) => void;
  onInsertCode?: (code: string) => void;
  onSetModel?: (model: string) => void;
  onTurnComplete?: () => void | Promise<void>;
  onReady?: () => void;
  /** SA4E-454 dot 8.3: secrets + globalState drive the real provider switch. */
  getSecrets?: () => vscode.SecretStorage | undefined;
  getGlobalState?: () => vscode.Memento | undefined;
  /** sendCombinedStatus + the model list refresh after a provider switch. */
  onAfterModelSwitch?: () => void;
  /** SA4E-482: host-owned steer/queue stores + subagent tab guard. */
  steerBuffer?: TurnSteerBuffer;
  queueManager?: TurnQueueManager;
  isSubagentTab?: (tabId: string | undefined) => boolean;
}

/** chat:chatHistory → the stored history. */
export function handleChatHistory(h: HandlerCtx): void {
  const engine = h.getEngine();
  // Access the store via the adapter's protected store property
  const store = (engine as any).store;
  if (!store) return;
  const history = store.getHistory ? store.getHistory() : [];
  h.sendToWebview({
    type: "chat:chatHistory",
    messages: history || [],
  } as any);
}

/** ready / refresh → state broadcast + resume prompt + graph nodes. */
export async function handleReady(h: HandlerCtx): Promise<void> {
  h.onReady?.();
  const pipelines = await h.getEngine().listPersistedPipelines();
  // Only show resume prompt for SDLC pipelines that are actively paused (not completed/cancelled)
  const paused = pipelines.find(p => p.status === "paused" && p.ticketKey);
  if (paused) {
    h.sendToWebview({ type: "chat:resumePrompt", threadId: paused.threadId, ticketKey: paused.ticketKey, phase: paused.phase, pausedAt: paused.lastUpdatedAt });
  }
  const nodes = h.getEngine().getCurrentNodeStates();
  h.sendToWebview({ type: "chat:graphUpdate", nodes });
  h.sendToWebview({ type: "chat:harnessConfig", thinkingCapChars: getThinkingCapChars() });
  if (h.workspaceRoot) {
    const key = normalizeRootKey(h.workspaceRoot);
    latestSenders.set(key, h.sendToWebview);
    void listDurableJobs(h.workspaceRoot).then((jobs) => h.sendToWebview({ type: "chat:jobsState", jobs }));
    if (!jobsSubscribed) {
      jobsSubscribed = true;
      onDurableJobsChanged((root, jobs) => {
        const sender = latestSenders.get(normalizeRootKey(root));
        if (sender) sender({ type: "chat:jobsState", jobs });
      });
    }
  }
}

let jobsSubscribed = false;
const latestSenders = new Map<string, HandlerCtx["sendToWebview"]>();

function normalizeRootKey(p: string): string {
  const norm = p.replace(/\\/g, "/").replace(/\/+$/, "");
  return process.platform === "win32" ? norm.toLowerCase() : norm;
}

export function handleNodeClick(h: HandlerCtx, nodeId: string): void {
  const nodes = h.getEngine().getCurrentNodeStates();
  const node = nodes.find(n => n.id === nodeId);
  if (node) h.sendToWebview({ type: "chat:nodeDetails", node, recentOutputs: [] });
}

/** SA4E-186: Route SELECT_AGENT to engine and confirm to webview with wiring result. */
export async function handleSelectAgent(h: HandlerCtx, agentId: string | null): Promise<void> {
  if (!agentId) return;
  const result = await h.getEngine().selectAgent(agentId);
  h.sendToWebview({
    type: "chat:agentSwitched",
    agentId: result.agentId,
    agentName: result.agentName,
    success: result.success,
    tabId: result.tabId,
    sessionRole: result.sessionRole,
    sessionPhase: result.sessionPhase,
    error: result.error,
  } as any);
}

export async function handleApproval(h: HandlerCtx, decision: string, feedback?: string): Promise<void> {
  const validDecisions = ["approve", "reject", "revise"] as const;
  if (!validDecisions.includes(decision as any)) return;
  await h.getEngine().handleApproval(decision, feedback);
}

/** Handle tool-level approval from webview (ToolApprovalGate). */
export function handleToolApproval(h: HandlerCtx, toolId: string, decision: string, rememberPattern?: string, scope?: string): void {
  const normalizedDecision = (decision === "approve" ? "approve" : "reject") as "approve" | "reject";
  // The in-chat sandbox_exec card owns its own toolIds (sandbox-approval-bridge.ts).
  if (tryResolveSandboxApproval(h.sendToWebview, toolId, decision, scope)) return;
  if (resolvePeerApprovalBranch(h, toolId, normalizedDecision)) return;
  resolveGateApproval(h, toolId, normalizedDecision, rememberPattern);
}

/** S-02(b): the PEER gate may own this toolId — resolve there FIRST (D6). */
function resolvePeerApprovalBranch(h: HandlerCtx, toolId: string, normalizedDecision: "approve" | "reject"): boolean {
  if (!tryResolvePeerApproval(toolId, normalizedDecision)) return false;
  h.sendToWebview({
    type: "chat:workingStatus",
    working: true,
    label: normalizedDecision === "approve" ? "Approved — peer turn running..." : "Rejected — peer turn aborted...",
  });
  return true;
}

/** Legacy engine gate path: pattern matcher + resolveApproval + label refresh (Fix J). */
function resolveGateApproval(h: HandlerCtx, toolId: string, normalizedDecision: "approve" | "reject", rememberPattern?: string): void {
  const gate = h.getEngine().approvalGate;
  if (!gate) return;
  // Store pattern for future auto-approve (legacy engine gate path only)
  if (normalizedDecision === "approve" && rememberPattern) {
    h.getEngine().commandPatternMatcher.addPattern(rememberPattern);
  }
  gate.resolveApproval(toolId, normalizedDecision);
  // Fix J: drop the stale "Waiting approval" label — the turn resumes now.
  h.sendToWebview({
    type: "chat:workingStatus",
    working: true,
    label: normalizedDecision === "approve" ? "Approved — running tool..." : "Rejected — continuing...",
  });
  debugLog(`[MessageHandler] toolApproval ${toolId} → ${normalizedDecision}`);
}
