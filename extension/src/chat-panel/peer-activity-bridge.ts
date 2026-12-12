/**
 * SA4E-445 — the bridge that turns a worker's TOOL ACTIVITY into the parent's
 * live "sub-agent activity" summary.
 *
 * WHY: the parent must see WHICH actions its sub-agents perform and HOW MANY
 * in total, rendered directly BELOW the spawn tool call it owns. The worker's
 * tool events already flow over the peer bus (`peer:tool-live`) — this bridge
 * counts them in the spawn-activity registry and forwards the fresh snapshot
 * to the webview, stamped with the PARENT tab id (the transcript that holds
 * the spawn tool block).
 *
 * Invariants:
 *  - ONLY the `start` phase is counted — the `end` phase is the SAME tool call
 *    and would double-count it;
 *  - a child that was never spawned by a spawn tool produces NO message (there
 *    is no block to anchor it to);
 *  - the bridge NEVER throws into the runtime (a dead panel view is harmless).
 */
import { onPeerToolLive } from '../pi-workflow/peer/runtime';
import { recordSpawnAction } from '../pi-workflow/peer/spawn-activity-registry';
import type { SpawnActivitySnapshot } from '../pi-workflow/peer/spawn-activity-types';
import type { ChatExtToWebviewMessage } from './message-protocol';

type SendToWebview = (msg: ChatExtToWebviewMessage) => void;

/** Forward the fresh snapshot of the spawn that owns the child. */
function forwardSnapshot(sendToWebview: SendToWebview, snapshot: SpawnActivitySnapshot): void {
  sendToWebview({
    type: 'chat:peerActivity',
    tabId: snapshot.parentTabId,
    spawnToolCallId: snapshot.spawnToolCallId,
    agents: snapshot.agents,
    total: snapshot.total,
  });
}

/**
 * Subscribe the peer tool activity to the webview's activity blocks.
 * Returns the unsubscribe function.
 */
export function wirePeerActivityBridge(sendToWebview: SendToWebview): () => void {
  return onPeerToolLive((event) => {
    try {
      if (!event || !event.event || event.event.phase !== 'start') return;
      const snapshot = recordSpawnAction(event.tabId, event.event.name);
      if (!snapshot) return;
      forwardSnapshot(sendToWebview, snapshot);
    } catch { /* a dead panel view must never break the runtime */ }
  });
}
