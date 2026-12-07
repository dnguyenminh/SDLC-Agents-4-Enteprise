/**
 * SA4E-445 — the CLOSE path (`peer_close_tab`).
 *
 * Moved out of tab-tools.ts so every file stays inside the 200-line budget
 * (the repo standard: ≤200 lines/file, ≤20 lines/function). The logic is
 * UNCHANGED — it is a move.
 */
import { closeSpawnedWorker } from './tab-cleanup.js';
import { textResult, envelopeOf } from './tool-results.js';
import { CloseTabParams } from './spawn-params.js';
import type { PeerBus } from './bus.js';
import type { PeerToolDefinition } from './tools.js';
import type { PeerTabManager } from './tab-types.js';

/** The pre-flight verdict of a close request. */
type ClosePreflight = { ok: true; tabId: string } | { ok: false; result: unknown };

/** Validate the target of a close request (non-empty + never the caller). */
function validateCloseTarget(callerTabId: string, params: unknown): ClosePreflight {
  const p = (params ?? {}) as { tabId?: string };
  if (typeof p.tabId !== 'string' || p.tabId.trim().length === 0) {
    return { ok: false, result: textResult({ error: { code: 'PEER_010', message: 'peer_close_tab requires a non-empty tabId.' } }) };
  }
  if (p.tabId === callerTabId) {
    return { ok: false, result: textResult({ error: { code: 'PEER_002', message: `A tab cannot close itself (caller: ${callerTabId}).` } }) };
  }
  return { ok: true, tabId: p.tabId };
}

/** `peer_close_tab` — close ONE peer tab and purge its context evidence. */
export async function executeCloseTab(
  callerTabId: string,
  bus: PeerBus,
  params: unknown,
  tabManager?: PeerTabManager,
): Promise<unknown> {
  const pre = validateCloseTarget(callerTabId, params);
  if (!pre.ok) return pre.result;
  try {
    await closeSpawnedWorker(bus, tabManager, pre.tabId);
    return textResult({ tabId: pre.tabId, closed: true });
  } catch (err) {
    return textResult(envelopeOf(err));
  }
}

/** The `peer_close_tab` tool definition. */
export function buildPeerCloseTabTool(
  callerTabId: string,
  bus: PeerBus,
  tabManager?: PeerTabManager,
): PeerToolDefinition {
  return {
    name: 'peer_close_tab',
    label: 'Peer close tab',
    description: 'Close an existing peer chat tab and purge its context evidence store. Cannot close self.',
    parameters: CloseTabParams,
    promptSnippet: 'Close an existing peer chat tab',
    promptGuidelines: [
      'Use peer_close_tab when a sub-agent has completed its task to free resources and context.',
      'Cannot close the calling tab itself.',
    ],
    execute: async (_id: string, params: unknown) => executeCloseTab(callerTabId, bus, params, tabManager),
  };
}
