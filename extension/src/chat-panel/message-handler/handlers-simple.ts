/**
 * MessageHandler — the simple switch cases (pick / model / mode / code / agent),
 * split out of message-handler.ts (SA4E-454 m3 size limits).
 */
import * as vscode from "vscode";
import type { ChatWebviewToExtMessage } from "../message-protocol";
import { handleNodeClick, handleSelectAgent, type HandlerCtx } from "./handlers-common";
import { updatePeerTabModel } from "../../pi-workflow/peer/lifecycle";
import { readProviderTurnConfig } from "../../pi-workflow/pi-provider-config-bridge";
import { applyExplicitModelSwitch } from "../chat-panel-provider/model-switch";
import { normalizeThinkingCapChars } from "../../config/harness-settings";
import {
  cancelDurableJob,
  clearFinishedDurableJobs,
  listDurableJobs,
  onDurableJobsChanged,
  pauseDurableJob,
  resumeDurableJobBackground,
} from "../../pi-workflow/jobs/durable-job-registry";

/**
 * chat:setModel — engine model + (EXPLICIT picks only) the peer registry.
 * SA4E-391 (restored SA4E-454 dot 8): ONLY an explicit user pick rewrites the
 * tab's peer-registry model + capabilities. A passive tab-switch
 * (explicit:false) sets the engine model only — it must NOT clobber another
 * tab's picked model in the registry (a switch sending "auto" was wiping a
 * tab's vision capability).
 * SA4E-454 dot 8.3 Muc 4: an explicit pick ALSO switches the REAL provider
 * (profileId → setActiveProfile + flat sync; providerId ≠ active → rewrite
 * llm.provider + llm.model), invalidates the turn-config cache and EVICTS the
 * cached SessionHost so the next turn runs on the new provider/baseUrl/key.
 */
/**
 * SA4E-454 dot 8.3.1: an explicit pick runs ONE sequential flow —
 * applyExplicitModelSwitch owns llm.provider + llm.model (no unawaited
 * onSetModel racing it), then invalidates + evicts only on a real switch.
 */
async function applyExplicitPick(msg: Extract<ChatWebviewToExtMessage, { type: "chat:setModel" }>, h: HandlerCtx): Promise<void> {
  await applyExplicitModelSwitch(
    { model: msg.model, providerId: msg.providerId, profileId: msg.profileId },
    readProviderTurnConfig().providerId,
    {
      getEngine: h.getEngine, secrets: h.getSecrets?.(), globalState: h.getGlobalState?.(),
      workspaceRoot: h.workspaceRoot, refresh: () => h.onAfterModelSwitch?.(),
    },
  );
  try {
    const activeTabId = h.getEngine().getActiveTabId();
    if (activeTabId) updatePeerTabModel(activeTabId, msg.model);
  } catch { /* non-fatal — registry update must not break the model pick */ }
}

async function handleSetModel(msg: Extract<ChatWebviewToExtMessage, { type: "chat:setModel" }>, h: HandlerCtx): Promise<void> {
  if (msg.explicit !== true) {
    // SA4E-454 dot 8.7.1 P0 #1: a PASSIVE tab-switch / webview-init must NEVER
    // write `sdlcAgents.llm.model` (onSetModel) — that wiped the configured
    // model and snapped the engine back to `models[0]` (Bonsai-8B) after a
    // Reload Window. Only a real (non-"auto") model is kept in RAM; "auto" is
    // ignored entirely so it never erases the engine's real model. Only an
    // EXPLICIT pick (applyExplicitPick) may write the settings.
    if (msg.model && msg.model !== "auto") h.setCurrentModel(msg.model);
    return;
  }
  await applyExplicitPick(msg, h);
}

/** The pick-context/attachment cases (dot 8.3 split ≤20 SLOC). */
function handlePickCase(msg: ChatWebviewToExtMessage, h: HandlerCtx): boolean {
  if (msg.type === "chat:pickContext") { if (h.onPickContext) h.onPickContext(msg.contextType); return true; }
  if (msg.type === "chat:pickAttachment") { if (h.onPickAttachment) h.onPickAttachment(); return true; }
  return false;
}

/** Pick-context + model + mode — returns true when handled. */
export async function handleSimpleCase(msg: ChatWebviewToExtMessage, h: HandlerCtx): Promise<boolean> {
  if (handlePickCase(msg, h)) return true;
  switch (msg.type) {
    case "chat:setModel":
      await handleSetModel(msg, h);
      return true;
    // SA4E-454 dot 8.3: "Connect Integration" (Ctrl+A) opens the Settings panel.
    case "chat:openSettings":
      void vscode.commands.executeCommand("sdlcAgents.openSettings");
      return true;
    case "chat:setThinkingCapChars":
      await handleSetThinkingCapChars(msg.value, h);
      return true;
    case "chat:jobsRefresh":
      await handleJobsRefresh(h);
      return true;
    case "chat:jobAction":
      await handleJobAction(msg.action, msg.jobId, h);
      return true;
    case "chat:setMode":
      applyAutopilotMode(h, msg.mode);
      return true;
    default:
      return handleCodeAgentCase(msg, h);
  }
}

/** Persist `sdlcAgents.harness.thinkingCapChars` (single source of truth) and echo back. */
async function handleSetThinkingCapChars(raw: unknown, h: HandlerCtx): Promise<void> {
  const value = normalizeThinkingCapChars(raw);
  const cfg = vscode.workspace.getConfiguration("sdlcAgents");
  await cfg.update("harness.thinkingCapChars", value, vscode.ConfigurationTarget.Global);
  h.sendToWebview({ type: "chat:harnessConfig", thinkingCapChars: value });
}

let jobsLiveSubscribed = false;
const liveJobSenders = new Map<string, HandlerCtx["sendToWebview"]>();

function normRoot(p: string): string {
  const n = p.replace(/\\/g, "/").replace(/\/+$/, "");
  return process.platform === "win32" ? n.toLowerCase() : n;
}

async function handleJobsRefresh(h: HandlerCtx): Promise<void> {
  if (!h.workspaceRoot) return;
  liveJobSenders.set(normRoot(h.workspaceRoot), h.sendToWebview);
  if (!jobsLiveSubscribed) {
    jobsLiveSubscribed = true;
    onDurableJobsChanged((root, jobs) => {
      const send = liveJobSenders.get(normRoot(root));
      if (send) send({ type: "chat:jobsState", jobs });
    });
  }
  const jobs = await listDurableJobs(h.workspaceRoot);
  h.sendToWebview({ type: "chat:jobsState", jobs });
}

/** Drive pause / resume / cancel on a durable background job and push updated state. */
async function handleJobAction(action: "pause" | "resume" | "cancel" | "clearFinished", jobId: string | undefined, h: HandlerCtx): Promise<void> {
  if (!h.workspaceRoot) return;
  try {
    if (action === "clearFinished") await clearFinishedDurableJobs(h.workspaceRoot);
    else if (!jobId) return;
    else if (action === "pause") pauseDurableJob(h.workspaceRoot, jobId);
    else if (action === "cancel") cancelDurableJob(h.workspaceRoot, jobId);
    else await resumeDurableJobBackground(h.workspaceRoot, jobId);
  } catch (err) {
    h.sendToWebview({ type: "chat:error", code: "JOB_ACTION_FAILED", message: err instanceof Error ? err.message : String(err), retryable: false });
  }
  const jobs = await listDurableJobs(h.workspaceRoot);
  h.sendToWebview({ type: "chat:jobsState", jobs });
}

/** Fix J: setCurrentMode + forward to the approval gate (auto-approve tools). */
function applyAutopilotMode(h: HandlerCtx, mode: import("../message-protocol").AutopilotMode): void {
  h.setCurrentMode(mode);
  h.getEngine().setAutopilotMode(mode);
}

/** Code insert/apply + graph node + agent switch — returns true when handled. */
async function handleCodeAgentCase(msg: ChatWebviewToExtMessage, h: HandlerCtx): Promise<boolean> {
  switch (msg.type) {
    case "chat:applyCode":
      if (h.onApplyCode) h.onApplyCode(msg.code, msg.filePath);
      return true;
    case "chat:insertCode":
      if (h.onInsertCode) h.onInsertCode(msg.code);
      return true;
    case "chat:graphNodeClick":
      handleNodeClick(h, msg.nodeId);
      return true;
    case "chat:selectAgent":
      await handleSelectAgent(h, (msg as any).agentId);
      return true;
    default:
      return false;
  }
}
