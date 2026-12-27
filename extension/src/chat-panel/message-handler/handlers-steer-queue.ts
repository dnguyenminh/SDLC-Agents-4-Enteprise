/**
 * SA4E-482 — Inbound handler for the 10 mid-turn steer & FIFO queue IPC messages.
 * Enforces SEC-04 (non-empty tabId), SEC-06 (TAB_READONLY on subagent tabs),
 * and delegates state ownership to TurnSteerBuffer / TurnQueueManager.
 */

import type { ChatWebviewToExtMessage } from "../message-protocol";
import type { TurnSteerBuffer } from "../turn-steer-buffer";
import type { TurnQueueManager, QueueItem } from "../turn-queue-manager";
import type { HandlerCtx } from "./handlers-common";
import { handleUserMessage, type UserMessageDeps } from "./user-message";
import { peekPeerRuntime } from "../../pi-workflow/peer/runtime";
import { getAgentRuns } from "../../pi-workflow/peer/agent-runs";

/** Fail-safe subagent/read-only tab check using existing peer & agent-run registries. */
export function isSubagentTabHost(tabId: string | undefined): boolean {
  if (!tabId?.trim()) return false;
  try {
    const meta = peekPeerRuntime()?.registry?.getEntry(tabId);
    if (meta?.parentTabId || meta?.readOnly) return true;
  } catch { /* fall through to agent-runs check */ }
  try {
    return !!getAgentRuns().getByTab(tabId)?.parentTabId;
  } catch {
    return false;
  }
}

export interface SteerQueueDeps extends HandlerCtx {
  steerBuffer: TurnSteerBuffer;
  queueManager: TurnQueueManager;
  userDeps: () => UserMessageDeps;
  isSubagentTab: (tabId: string | undefined) => boolean;
}

function rejectReadOnly(msg: ChatWebviewToExtMessage, deps: SteerQueueDeps, tabId: string): void {
  if (msg.type === "chat:steerMessage" || msg.type === "chat:cancelSteer") {
    deps.sendToWebview({
      type: "chat:steerStatus", tabId, steerId: msg.steerId,
      status: "not_injected", errorCode: "TAB_READONLY",
      reason: "Subagent tab is read-only", updatedAt: new Date().toISOString(),
    });
    return;
  }
  const snap = deps.queueManager.getState(tabId);
  deps.sendToWebview({
    type: "chat:queueState", tabId, ...snap,
    errorCode: "TAB_READONLY", errorMessage: "Subagent tab is read-only",
  });
}

function rejectMissingTab(msg: ChatWebviewToExtMessage, deps: SteerQueueDeps): void {
  if (msg.type === "chat:steerMessage" || msg.type === "chat:cancelSteer") {
    deps.sendToWebview({
      type: "chat:steerStatus", tabId: "", steerId: msg.steerId ?? "",
      status: "not_injected", errorCode: "INVALID_PAYLOAD",
      reason: "Missing tabId", updatedAt: new Date().toISOString(),
    });
    return;
  }
  deps.sendToWebview({
    type: "chat:queueState", tabId: "", status: "paused", items: [],
    errorCode: "INVALID_PAYLOAD", errorMessage: "Missing tabId",
  });
}

function isSteerQueueMessage(type: string): boolean {
  return type === "chat:steerMessage" || type === "chat:cancelSteer"
    || type.startsWith("chat:queue");
}

function isTabBusy(deps: SteerQueueDeps, tabId: string): boolean {
  const engine = deps.getEngine() as unknown as { isTurnRunning?: (id: string) => boolean; turnInFlight?: unknown };
  if (typeof engine.isTurnRunning === "function") return engine.isTurnRunning(tabId);
  return Boolean(engine.turnInFlight);
}

async function handleSteerCase(msg: ChatWebviewToExtMessage, deps: SteerQueueDeps): Promise<void> {
  if (msg.type === "chat:steerMessage") {
    if (!isTabBusy(deps, msg.tabId)) {
      deps.sendToWebview({
        type: "chat:steerStatus", tabId: msg.tabId, steerId: msg.steerId,
        status: "not_injected", errorCode: "NO_ACTIVE_TURN",
        reason: "No active turn running", updatedAt: new Date().toISOString(),
      });
      return;
    }
    deps.steerBuffer.enqueue({
      steerId: msg.steerId, tabId: msg.tabId, text: msg.text,
      context: msg.context, attachments: msg.attachments,
    });
    return;
  }
  if (msg.type === "chat:cancelSteer") {
    deps.steerBuffer.cancelPending(msg.tabId, msg.steerId);
  }
}

async function handleQueueCase(msg: ChatWebviewToExtMessage, deps: SteerQueueDeps): Promise<void> {
  const q = deps.queueManager;
  switch (msg.type) {
    case "chat:queueAdd":
      q.enqueue(msg.tabId, msg.text, msg.context, msg.attachments);
      break;
    case "chat:queueUpdate":
      q.update(msg.tabId, msg.itemId, { text: msg.text, context: msg.context, attachments: msg.attachments });
      break;
    case "chat:queueRemove":
      q.remove(msg.tabId, msg.itemId);
      break;
    case "chat:queueReorder":
      q.reorder(msg.tabId, msg.itemId, msg.toIndex);
      break;
    case "chat:queueSendNext":
      q.sendNext(msg.tabId, msg.itemId);
      break;
    case "chat:queuePause":
      q.pause(msg.tabId, "user");
      break;
    case "chat:queueResume": {
      q.resume(msg.tabId);
      if (!isTabBusy(deps, msg.tabId)) {
        const next = q.tryDequeueNext(msg.tabId, "normal");
        if (next) void runDequeuedTurn(next, deps);
      }
      break;
    }
    case "chat:queueClear":
      q.clear(msg.tabId);
      break;
  }
}

/** Execute a dequeued item through handleUserMessage (preserves slash/attachment/ticket routing). */
export async function runDequeuedTurn(item: QueueItem, deps: SteerQueueDeps): Promise<void> {
  await handleUserMessage(item.text, item.context, item.tabId, deps.userDeps(), item.attachments);
}

/** Main dispatcher for the 10 steer/queue inbound messages. */
export async function handleSteerQueueCase(
  msg: ChatWebviewToExtMessage,
  deps: SteerQueueDeps,
): Promise<boolean> {
  if (!isSteerQueueMessage(msg.type)) return false;
  const tabId = (msg as { tabId?: string }).tabId;
  if (typeof tabId !== "string" || !tabId.trim()) {
    rejectMissingTab(msg, deps);
    return true;
  }
  if (deps.isSubagentTab(tabId)) {
    rejectReadOnly(msg, deps, tabId);
    return true;
  }
  if (msg.type === "chat:steerMessage" || msg.type === "chat:cancelSteer") {
    await handleSteerCase(msg, deps);
  } else {
    await handleQueueCase(msg, deps);
  }
  return true;
}
