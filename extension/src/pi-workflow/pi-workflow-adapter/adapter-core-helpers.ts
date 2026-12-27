/**
 * Helper builders extracted from AdapterCore to keep adapter-core.ts <= 200 lines.
 */
import type { AutopilotMode, ChatExtToWebviewMessage } from '../../chat-panel/message-protocol';
import type { CommandPatternMatcher } from '../../chat/engine/CommandPatternMatcher';
import type { ToolApprovalGate } from '../../chat/engine/ToolApprovalGate';
import { debugError } from '../../debug-logger';
import type { McpBridge } from '../../mcp/mcp-bridge';
import { createToolApprovalGateHandler } from '../pi-workflow-gate.js';
import {
  recordApprovalRequested,
  recordApprovalResolved,
  threadStateOf,
} from '../session-host/thread-state-ledger.js';
import { purgeSessionEvidence } from '../session-host/session-evidence-store.js';

/** Fold the ToolApprovalGate snapshot into the durable thread-state ledger. */
export function syncApprovalThreadState(
  activeTab: string | undefined,
  snapshot: Array<{ toolCallId: string; requestedAt: number }>,
): void {
  try {
    if (!activeTab) return;
    const prev = threadStateOf(activeTab)?.pendingApprovals ?? [];
    const prevIds = new Set(prev.map((p) => p.toolUseId));
    const nextIds = new Set(snapshot.map((s) => s.toolCallId));
    for (const s of snapshot) {
      if (!prevIds.has(s.toolCallId)) {
        recordApprovalRequested(activeTab, {
          toolUseId: s.toolCallId,
          toolName: '',
          question: '',
          requestedAt: s.requestedAt,
        });
      }
    }
    for (const p of prev) {
      if (!nextIds.has(p.toolUseId)) recordApprovalResolved(activeTab, p.toolUseId);
    }
  } catch (err) {
    debugError('[PiWorkflowAdapter] thread-state approval sync failed', err as Error);
  }
}

/** Build the SEC-289-03 gate handler wired to UI working-status & approval events. */
export function buildAdapterGateHandler(
  approvalGate: ToolApprovalGate,
  patternMatcher: CommandPatternMatcher,
  getMode: () => AutopilotMode,
  onEvent: (msg: ChatExtToWebviewMessage) => void,
) {
  return createToolApprovalGateHandler(approvalGate, patternMatcher, {
    getMode,
    onApprovalPending: (toolName, toolUseId) => {
      onEvent({
        type: 'chat:workingStatus',
        working: true,
        label: `Waiting approval: ${toolName} (auto-rejects on timeout)`,
      } as ChatExtToWebviewMessage);
      onEvent({
        type: 'chat:toolApprovalPending',
        toolId: toolUseId,
        toolName,
      } as ChatExtToWebviewMessage);
    },
  });
}

/** Purge session evidence for the active tab and any other active agent tabs. */
export function purgeAdapterEvidence(
  activeTab: string | undefined,
  agentTabs: Iterable<string>,
  workspaceRoot: string,
  mcpBridge: McpBridge,
): void {
  if (activeTab) purgeSessionEvidence(activeTab, workspaceRoot, mcpBridge);
  for (const tabId of agentTabs) {
    if (tabId !== activeTab) purgeSessionEvidence(tabId, workspaceRoot, mcpBridge);
  }
}
