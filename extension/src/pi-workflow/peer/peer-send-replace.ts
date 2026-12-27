/**
 * SA4E-445 fix #6 — `peer_send` mode `replace`: cancel the target tab's
 * current work before the new message is sent.
 *
 * Extracted from peer-send-execute.ts, where the block was duplicated in the
 * legacy and the negotiated paths and swallowed the host-abort failure with
 * `catch { /* ignore *\/ }` (code-standards: never swallow an error).
 */
import { debugLog } from '../../debug-logger.js';
import { peekPeerRuntime } from './runtime.js';
import type { PeerBus } from './bus.js';

/**
 * Cancel the running + queued work of `targetTabId` (best-effort, logged).
 * @param bus the peer bus (registry + task queue of the target)
 * @param targetTabId the fully resolved target tab id
 */
export async function cancelTargetForReplace(bus: PeerBus, targetTabId: string): Promise<void> {
  if (peekPeerRuntime()) {
    const { markPeerCancelled } = await import('./peer-cancel.js');
    markPeerCancelled(targetTabId);
  }
  const workspaceRoot = bus.deps.registry.getEntry(targetTabId)?.workspaceRoot;
  if (workspaceRoot) {
    const { abortSessionHost } = await import('../session-host/registry.js');
    const aborted = await abortSessionHost(workspaceRoot, targetTabId);
    if (!aborted) debugLog(`[peer_send replace] no running host to abort on tab ${targetTabId}`);
  }
  bus.deps.tasks.cancelQueuedFor(targetTabId, (id) => ({ code: 'PEER_009', message: `Task ${id} cancelled by peer_send replace mode` }));
}
