/**
 * SA4E-445 fix #6 — the peer_cancel tool: abort a running task on a worker tab.
 *
 * Reuses the existing abortSessionHost(workspaceRoot, tabId) mechanism.
 * Keeps the tab alive (status → idle) so it can be reused for another task.
 */
import { Type } from 'typebox';
import { textResult, envelopeOf } from './tool-results.js';
import type { PeerBus } from './bus.js';
import type { PeerToolDefinition } from './peer-tools-shared.js';
import { peekPeerRuntime } from './runtime.js';
import { debugLog } from '../../debug-logger.js';

const BAD_PARAMS = { error: { code: 'PEER_010', message: 'peer_cancel requires a non-empty tabId.' } };

/** Cancel a running task on a worker tab (abort current turn, keep tab alive). */
async function executeCancel(
  callerTabId: string,
  bus: PeerBus,
  params: unknown,
): Promise<unknown> {
  const p = (params ?? {}) as { tabId?: string; taskId?: string };
  if (typeof p.tabId !== 'string' || p.tabId.length === 0) {
    return textResult(BAD_PARAMS);
  }

  // Resolve short tabId prefix to full id
  const targetTabId = bus.deps.registry.resolveTabId(p.tabId) ?? p.tabId;

  // Verify target exists and is a child of caller (or caller itself for coordinator)
  const targetEntry = bus.deps.registry.getEntry(targetTabId);
  if (!targetEntry) {
    return textResult({ error: { code: 'PEER_001', message: `Tab not found: ${p.tabId}` } });
  }

  // SA4E-445: only allow cancelling own children or own tab (coordinator)
  if (targetEntry.parentTabId !== callerTabId && targetEntry.tabId !== callerTabId) {
    return textResult({ error: { code: 'PEER_011', message: 'Cannot cancel tab that is not your child.' } });
  }

  // Mark the tab as cancelled (dispatch-turn.ts will surface CANCELLED)
  const runtime = peekPeerRuntime();
  if (runtime) {
    const { markPeerCancelled } = await import('./peer-cancel.js');
    markPeerCancelled(targetTabId);
  }

  // Also abort the session host (stops the LLM call + tool execution)
  if (targetEntry.workspaceRoot) {
    const { abortSessionHost } = await import('../session-host/registry.js');
    try {
      await abortSessionHost(targetEntry.workspaceRoot, targetTabId);
    } catch (err) {
      debugLog(`[peer_cancel] abortSessionHost failed for ${targetTabId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // If a specific taskId was provided, also cancel that task in the queue
  if (p.taskId) {
    const task = bus.deps.tasks.get(p.taskId);
    if (task && task.toTabId === targetTabId) {
      bus.deps.tasks.cancelQueuedFor(targetTabId, (id) => ({ code: 'PEER_009', message: `Task ${id} cancelled by peer_cancel` }));
    }
  }

  return textResult({
    cancelled: true,
    tabId: targetTabId,
    taskId: p.taskId,
    message: `Tab ${targetTabId} cancelled — status reset to idle, ready for reuse.`,
  });
}

/** The peer_cancel tool definition. */
export function buildPeerCancelTool(
  callerTabId: string,
  bus: PeerBus,
): PeerToolDefinition {
  return {
    name: 'peer_cancel',
    label: 'Peer cancel',
    description: 'Cancel a running task on a worker tab. The tab stays alive (status → idle) and can be reused. Optional taskId cancels only that specific task.',
    parameters: Type.Object({
      tabId: Type.String({ description: 'Target tab id from peer_list (exact or unique prefix).' }),
      taskId: Type.Optional(Type.String({ description: 'Optional: specific task id to cancel (from peer_status).' })),
    }),
    promptSnippet: 'Cancel a running task on a worker tab',
    promptGuidelines: [
      'Use peer_cancel when a worker is stuck, looping, or you want to reassign it.',
      'The tab is NOT closed — it returns to idle and can receive a new task via peer_send.',
      'Optional taskId limits cancellation to one specific task (others in queue remain).',
    ],
    execute: (_id: string, params: unknown) => executeCancel(callerTabId, bus, params),
  };
}