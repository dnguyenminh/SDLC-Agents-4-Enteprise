/**
 * Message Handler chat/pipeline routing --- KSA-210
 */

import * as vscode from "vscode";
import { debugLog } from "../debug-logger";
import { PiWorkflowAdapter } from "../pi-workflow";
import { ChatExtToWebviewMessage, AutopilotMode } from "./message-protocol";
import { SDLCPhase } from "../mcp/state-types";

/** Pattern matching for ticket-based commands */
const TICKET_PATTERN = /^([A-Z]+-\d+)\s+(.+)$/;

/** Direct command patterns */
const DIRECT_COMMANDS: Record<string, string> = { status: "status", resume: "resume", cancel: "cancel" };

/** Phase keywords for ticket commands */
const PHASE_KEYWORDS: Record<string, SDLCPhase> = {
  brd: "requirements", "tao brd": "requirements", fsd: "specification",
  "tao fsd": "specification", tdd: "design", "tao tdd": "design",
  stp: "test_planning", "tao stp": "test_planning", implement: "implementation",
  test: "testing", deploy: "deployment", full: "all",
};

export function parsePhase(action: string): SDLCPhase {
  for (const [keyword, phase] of Object.entries(PHASE_KEYWORDS)) {
    if (action.includes(keyword)) { return phase; }
  }
  return "all";
}

/** SEC-01: allowlisted ContextItem tags for XML context wrapping. */
const ALLOWED_CTX_TYPES = new Set([
  "file", "spec", "gitDiff", "terminal", "problems", "folder", "currentFile", "steering", "mcp",
]);

function escapeXmlAttr(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeClosingTag(value: string, tagName: string): string {
  return value.replace(new RegExp(`</\\s*${tagName}\\s*>`, "gi"), `<\\/${tagName}>`);
}

export function buildEnrichedText(text: string, context?: Array<{ type: string; label: string; path?: string; content?: string }>): string {
  if (!context || context.length === 0) return text;
  const sections: string[] = [];
  for (const item of context) {
    const tag = ALLOWED_CTX_TYPES.has(item.type) ? item.type : "file";
    const label = escapeXmlAttr(item.label ?? "");
    if (item.content) {
      const safeContent = escapeClosingTag(escapeClosingTag(item.content, tag), "context");
      sections.push(`<${tag} name="${label}">\n${safeContent}\n</${tag}>`);
    } else if (item.path) {
      sections.push(`<${tag} name="${label}" path="${escapeXmlAttr(item.path)}" />`);
    }
  }
  if (sections.length > 0) { return `<context>\n${sections.join("\n")}\n</context>\n\n${text}`; }
  return text;
}

export async function routeUserMessage(
  text: string,
  enrichedText: string,
  getEngine: () => PiWorkflowAdapter,
  sendToWebview: (msg: ChatExtToWebviewMessage) => void,
  onTurnComplete?: () => void | Promise<void>,
  // SA4E-391 multimodal: user-attached images for the plain-chat turn.
  images?: Array<{ data: string; mimeType: string }>,
  // SA4E-391: when true, images are ONLY for peer_send delegation (this tab's
  // model is non-vision) — they must NOT be fed to this model's own prompt.
  imagesForDelegationOnly?: boolean,
  // SA4E-391 cross-tab routing: the submitting tab's id (webview UUID). Passed
  // to the engine so the turn's origin is pinned to the tab that produced it.
  tabId?: string
): Promise<void> {
  const textTrimmed = text.trim().toLowerCase();

  const tabTag = tabId ? { tabId } : {};

  // Direct commands
  if (DIRECT_COMMANDS[textTrimmed]) {
    debugLog(` handleUserMessage: routed to DIRECT COMMAND "${textTrimmed}"`);
    await handleDirectCommand(DIRECT_COMMANDS[textTrimmed], getEngine, sendToWebview, tabId);
    sendToWebview({ type: "chat:workingStatus", working: false, ...tabTag });
    return;
  }

  // Agent command prefix — SA4E-370 S2: cosmetic [Agent: X] prefix retired.
  // The active agent's persona (injected via selectAgent wiring) drives the turn.
  const agentMatch = text.trim().match(/^\/([a-z][-a-z]*)\s+(.+)$/i);
  if (agentMatch) {
    const [, , agentTask] = agentMatch;
    debugLog(` handleUserMessage: routed to AGENT (prefix retired, persona drives turn)`);
    sendToWebview({ type: "chat:workingStatus", working: true, label: "Agent turn --- working...", ...tabTag });
    await getEngine().invokeChat(agentTask, images, imagesForDelegationOnly, tabId);
    if (onTurnComplete) { await onTurnComplete(); }
    sendToWebview({ type: "chat:workingStatus", working: false, ...tabTag });
    return;
  }

  // Ticket pattern
  const match = text.trim().match(TICKET_PATTERN);
  if (match) {
    const ticketKey = match[1];
    const action = match[2].trim().toLowerCase();
    const phase = parsePhase(action);
    debugLog(` handleUserMessage: routed to SDLC ticket=${ticketKey} phase=${phase}`);
    sendToWebview({ type: "chat:workingStatus", working: true, label: `${ticketKey} --- ${phase}`, ...tabTag });
    await getEngine().invoke(ticketKey, phase, enrichedText, undefined, undefined, tabId);
    if (onTurnComplete) { await onTurnComplete(); }
    sendToWebview({ type: "chat:workingStatus", working: false, ...tabTag });
    return;
  }

  // All other -> chat
  debugLog(` handleUserMessage: routed to CHAT (invokeChat)`);
  await getEngine().invokeChat(enrichedText, images, imagesForDelegationOnly, tabId);
  debugLog(` handleUserMessage: invokeChat RETURNED`);

  // Fire agentStop hooks
  try { const engine = getEngine(); await engine.hookEngine.fireAgentStop(engine.getStreamHandler()); } catch (hookErr) {
    // agentStop hook failures are non-fatal but must be logged for observability
    debugLog(`[MessageRouting] agentStop hook error (non-fatal): ${(hookErr as Error).message}`);
  }

  // SA4E-182: Update context usage after chat completes
  if (onTurnComplete) { await onTurnComplete(); }

  sendToWebview({ type: "chat:workingStatus", working: false, ...tabTag });
}

async function handleDirectCommand(command: string, getEngine: () => PiWorkflowAdapter, sendToWebview: (msg: ChatExtToWebviewMessage) => void, tabId?: string): Promise<void> {
  switch (command) {
    case "status": {
      const nodes = getEngine().getCurrentNodeStates();
      sendToWebview({ type: "chat:graphUpdate", nodes });
      break;
    }
    case "resume": {
      const pipelines = await getEngine().listPersistedPipelines();
      const paused = pipelines.find(p => p.status === "paused");
      if (paused) { await getEngine().resume(paused.threadId); }
      else { sendToWebview({ type: "chat:error", code: "NO_PIPELINE", message: "No paused pipeline to resume.", retryable: false }); }
      break;
    }
    case "cancel": {
      const targetTabId = tabId || getEngine().getActiveTabId?.();
      if (targetTabId) getEngine().cancel(targetTabId, "current_only");
      break;
    }
  }
}
