/**
 * Chat Panel Message Protocol — KSA-210 + KSA-230
 * Type definitions for postMessage communication between
 * the Chat Panel webview and extension host.
 * Enhanced with Kiro-style UI features: context mentions, attachments,
 * model selector, autopilot toggle, tool calls, inline actions.
 */

import {
  SDLCPhase,
  PipelineStatus,
  ApprovalDecision,
  StreamEventType,
  PipelineGraphNode,
  QualityGateCheckpoint,
  ChatMessage,
  AgentOutput,
} from "../mcp/state-types";
import { ContextUsagePayload } from "./context-usage-tracker";
/** The inline approval card of a blocked sandbox_exec call (sandbox-approval-preview.ts). */
import type { SandboxApprovalDetail as ToolApprovalDetail } from "../pi-workflow/session-host/sandbox-approval-preview";
import type { ChatSteerQueueInboundMessage, ChatSteerQueueOutboundMessage } from "./steer-queue-protocol";
export type {
  SteerDeliveryStatus, QueueItemStatus, QueueRunState, QueuePauseReason,
  SteerQueueErrorCode, AttachmentSummary, QueueItemSummary, TurnCompletionReason,
} from "./steer-queue-protocol";

// === Context & Attachment Types ===

export interface ContextItem {
  type: "file" | "folder" | "problems" | "gitDiff" | "terminal" | "spec" | "currentFile" | "steering" | "mcp";
  label: string;
  path?: string;
  content?: string;
}

export interface AttachmentItem {
  name: string;
  type: string; // MIME type
  size: number;
  uri: string; // webview-local URI or base64 data URI
}

export interface ToolCallDisplay {
  id: string;
  name: string;
  args?: Record<string, unknown>;
  status: "running" | "completed" | "failed";
  result?: string;
  duration?: number;
}

export type AutopilotMode = "autopilot" | "supervised";
export type ModelOption = "auto" | "claude-sonnet" | "claude-haiku" | "gpt-4o" | "ollama" | "kiro";

/** A model entry presented in the Chat Panel model dropdown */
export interface ChatModelEntry {
  id: string;
  name: string;
  /** Short description of the model's capabilities (from Kiro API). KSA-237 */
  description?: string;
  /** Credit cost multiplier (1 = standard, 1.9 = premium, 0 = free). KSA-237 */
  rateMultiplier?: number;
  /** Real context window (tokens) when the gateway's /v1/models reports it (context_length / meta.n_ctx). SA4E-369 */
  contextWindow?: number;
  /** Model's max OUTPUT tokens (max_tokens / max_completion_tokens) when the gateway's /v1/models reports it. CHAT-LOOP-CONT: used by budget gates instead of hardcoded 16384. */
  maxOutputTokens?: number;
  /** SA4E-454 dot 8.3: display label of the owning provider ("Nvidia", "LM Studio", …). */
  provider?: string;
  /** SA4E-454 dot 8.3: raw provider id (registry key) — drives the provider switch. */
  providerId?: string;
  /** SA4E-454 dot 8.3: owning profile id (multi-provider profiles in globalState). */
  profileId?: string;
  /** SA4E-454 dot 8.3: rateMultiplier === 0 (free-tier model). */
  isFree?: boolean;
}

// === Webview → Extension Messages ===

export type ChatWebviewToExtMessage =
  | { type: "chat:userMessage"; text: string; context?: ContextItem[]; attachments?: AttachmentItem[]; tabId?: string }
  | { type: "chat:approvalAction"; decision: ApprovalDecision; feedback?: string }
  | { type: "chat:graphNodeClick"; nodeId: string }
  | { type: "chat:cancelStream"; streamId?: string; tabId?: string; scope?: "current_only" | "all" }
  | { type: "chat:clearHistory" }
  | { type: "chat:resumePipeline"; threadId: string; runId?: string }
  | { type: "chat:startFresh" }
  | { type: "chat:pickContext"; contextType: "file" | "folder" | "problems" | "gitDiff" | "terminal" | "spec" | "currentFile" | "steering" | "mcp" }
  | { type: "chat:pickAttachment" }
  /** SA4E-454 dot 8.3: providerId/profileId carry the real provider switch (explicit picks only). */
  | { type: "chat:setModel"; model: string; providerId?: string; profileId?: string; explicit?: boolean }
  /** SA4E-454 dot 8.3: the picker's "Connect Integration" (Ctrl+A) opens the Settings panel. */
  | { type: "chat:openSettings" }
  | { type: "chat:setThinkingCapChars"; value: number }
  | { type: "chat:jobsRefresh" }
  | { type: "chat:jobAction"; action: "pause" | "resume" | "cancel" | "clearFinished"; jobId?: string }
  | { type: "chat:setMode"; mode: AutopilotMode }
  | { type: "chat:applyCode"; code: string; filePath?: string }
  | { type: "chat:insertCode"; code: string }
  | { type: "tab:create" }
  | { type: "tab:switch"; payload: { tabId: string } }
  | { type: "tab:close"; payload: { tabId: string } }
  | { type: "tab:rename"; payload: { tabId: string; newName: string } }
  | { type: "chat:saveState"; payload: { tabs: unknown[]; activeTabId: string } }
  | { type: "chat:selectAgent"; agentId: string | null }
  | { type: "chat:toolApproval"; toolId: string; decision: string; rememberPattern?: string; scope?: string }
  /** SA4E-369: export the ACTIVE conversation (tab model incl. tool calls/results) to a file. */
  | { type: "chat:exportConversation"; format: "markdown" | "json"; tab: { id?: string; name?: string; messages: unknown[] }; model?: string; mode?: string }
  /** SA4E-369: copy ONE message (or one tool call) as Markdown to the clipboard. */
  | { type: "chat:copyMessage"; entry: Record<string, unknown> }
  | { type: "ready" }
  | { type: "refresh" }
  | { type: "chat:chatHistory" }
  | ChatSteerQueueInboundMessage;

// === Extension → Webview Messages ===

export type ChatExtToWebviewMessage =
  | { type: "chat:streamChunk"; streamId: string; nodeId: string; eventType: StreamEventType; content: string; timestamp: string; metadata?: Record<string, unknown>; originTabId?: string }
  | { type: "chat:streamComplete"; streamId: string; nodeId: string; finalContent: string; metadata?: Record<string, unknown>; originTabId?: string }
  | { type: "chat:graphUpdate"; nodes: PipelineGraphNode[] }
  | { type: "chat:approvalRequest"; checkpoint: QualityGateCheckpoint }
  | { type: "chat:chatHistory"; messages: ChatMessage[] }
  | { type: "chat:pipelineStatus"; status: PipelineStatus; phase: SDLCPhase; ticketKey: string }
  | { type: "chat:nodeDetails"; node: PipelineGraphNode; recentOutputs: AgentOutput[] }
  | { type: "chat:resumePrompt"; threadId: string; ticketKey: string; phase: SDLCPhase; pausedAt: string }
  | { type: "chat:error"; code: string; message: string; retryable: boolean }
  | { type: "chat:toolCall"; toolCall: ToolCallDisplay; originTabId?: string }
  | { type: "chat:toolCallUpdate"; id: string; status: ToolCallDisplay["status"]; result?: string; duration?: number; originTabId?: string }
  /** SA4E-369 AC4: a peer task arrived in tab `tabId` — receiving-tab badge
   *  increment + `[Peer inbound] from <fromTabId>` transcript prefix row.
   *  SA4E-445 Z5: `taskKbId` is the claim-check pointer of the persisted brief. */
  | { type: "chat:peerInbound"; tabId: string; fromTabId: string; fromAgentName: string; taskId: string; preview: string; message: string; taskKbId?: number | null }
  /** SA4E-369 AC4: the receiving tab's auto-run peer turn settled — reply (or
   *  curated failure) appended to that tab's transcript below the prefix row.
   *  SA4E-445 Z5: `replyKbId` + `parentTabId` make the reply traceable. */
  | { type: "chat:peerTurnSettled"; tabId: string; taskId: string; ok: boolean; text?: string; error?: { code: string; message: string }; replyKbId?: number | null; parentTabId?: string }
  /**
   * SA4E-445 Z5: the INBOUND reply of ONE sub-agent, hydrated with its FULL
   * text for the parent tab. The user always sees the whole report (never
   * only a KB id) and can jump to the child tab with one click.
   */
  | {
      type: "chat:peerReplyHydrated";
      parentTabId: string;
      workerTabId: string;
      role: string;
      scope: string;
      round: number;
      status: "completed" | "running" | "dead" | "skipped";
      taskKbId: number | null;
      replyKbId: number | null;
      verifiedCount: number;
      /** Full hydrated text for human readability (never truncated to a KB id). */
      text: string;
    }
  /** SA4E-445: the live sub-agent activity of ONE spawn — the action types each
   *  child performs with their counts. `tabId` is the PARENT tab (the one whose
   *  transcript holds the spawn tool block the activity renders below). */
  | { type: "chat:peerActivity"; tabId: string; spawnToolCallId: string;
      agents: Array<{ tabId: string; role: string; title?: string; actions: Array<{ name: string; count: number }>; total: number }>;
      total: number }
  /** Fix J: a tool is waiting for user consent — the webview shows Approve/Reject on the working bar.
   *  SA4E-369 S-02: `peer` marks the same surface for a peer-turn tool call (D6 human approval). */
  | { type: "chat:toolApprovalPending"; toolId: string; toolName: string; peer?: boolean; originTabId?: string; detail?: ToolApprovalDetail }
  | { type: "chat:contextPicked"; item: ContextItem }
  | { type: "chat:configUpdate"; model: string; mode: AutopilotMode; availableModels: ModelOption[] }
  | { type: "chat:models"; provider: string; models: ChatModelEntry[]; selected: string; supportsAuto: boolean; selectedProfileId?: string }
  | { type: "chat:workingStatus"; working: boolean; label?: string; tabId?: string }
  | { type: "chat:loopState"; tabId?: string; retry: number; maxRetries: number; elapsedMs: number; sources: number; episodicEvents?: number; done: boolean; missing: string[]; checks: string[]; doneCriteria: string[] }
  | { type: "tab:updated"; payload: { tabs: Array<{ id: string; name: string; messages: unknown[]; tokenCount: number; maxTokens: number }>; activeTabId: string } }
  | { type: "tab:contextUpdate"; payload: { tabId: string; tokenCount: number; maxTokens: number; percentage: number; threshold: string; breakdown?: { conversation: number; mcpTools: number; steering: number }; breakdownTokens?: { conversation: number; mcpTools: number; steering: number }; tier?: "small" | "medium" | "large"; modelId?: string } }
  | { type: "chat:steeringLoaded"; rules: Array<{ name: string; file: string }> }
  | { type: "chat:agentsLoaded"; agents: Array<{ id: string; name: string; description: string; role?: string; phase?: string; model?: string; personaBody: string }> }
  | { type: "chat:hookTriggered"; hook: { name: string; type: string; status: "running" | "completed" | "skipped" } }
  | { type: "chat:contextUsage"; payload: ContextUsagePayload }
  /**
   * SA4E-445 — EVERY tab's history was wiped (host side): the webview drops
   * its tabs + messages and keeps ONE fresh empty tab.
   */
  | { type: "chat:clearAllHistory" }
  | { type: "chat:agentSwitched"; agentId: string | null; agentName: string; success: boolean; tabId?: string; sessionRole?: string; sessionPhase?: string; error?: string }
  | { type: "serverStatus"; status: "connected" | "disconnected" | "failed" }
  | { type: "chat:mcpServers"; servers: Array<{ name: string; status: string }> }
  | { type: "chat:harnessConfig"; thinkingCapChars: number }
  | { type: "chat:jobsState"; jobs: Array<{ id: string; kind: string; status: string; total: number; cursor: number; succeeded: number; skipped: number; failed: number; errorCount: number; lastError?: string; createdAt: string; updatedAt: string }> }
  | { type: "chat:engineEvent"; id: number; event: string; data: unknown; runId?: string; originTabId?: string }
  | { type: "chat:engineResync"; runId?: string; summary: Record<string, unknown>; state?: Record<string, unknown>; originTabId?: string }
  | ChatSteerQueueOutboundMessage;
