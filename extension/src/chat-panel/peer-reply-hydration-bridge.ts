/**
 * SA4E-445 Z5 (Lớp C) — the UI HYDRATION bridge of the inbound reply.
 *
 * The agent wire plane carries only POINTERS (the KB id + the local path).
 * The USER must nevertheless see the FULL report — so the bridge hydrates
 * the text (RAM → local disk → `mem_get`) and pushes it to the PARENT tab
 * as `chat:peerReplyHydrated` (with a 1-click jump to the child tab).
 */
import * as fs from 'node:fs';
import type { ChatExtToWebviewMessage } from './message-protocol';
import { onPeerReplyEnvelope } from '../pi-workflow/peer/runtime';
import { tryWorkerFindingsKb } from '../pi-workflow/peer/worker-findings-kb-port';
import { extractText } from '../pi-agent/context-retrieval/search-provider';
import type { PeerReplyEnvelopeEvent } from '../pi-workflow/peer/types-events';

type SendToWebview = (msg: ChatExtToWebviewMessage) => void;

/** The text from the local copy of the reply (undefined when it is gone). */
function fromDisk(localPath?: string): string | undefined {
  if (!localPath) return undefined;
  try {
    if (!fs.existsSync(localPath)) return undefined;
    return fs.readFileSync(localPath, 'utf8');
  } catch { return undefined; }
}

/** The text from the KB (`mem_get`) — undefined when the KB is unavailable. */
async function fromKb(replyKbId: number | null): Promise<string | undefined> {
  if (replyKbId === null) return undefined;
  const kb = tryWorkerFindingsKb();
  if (!kb) return undefined;
  try {
    const text = extractText(await kb.callTool('mem_get', { id: replyKbId })) ?? '';
    return text.trim() ? text : undefined;
  } catch { return undefined; }
}

/**
 * Hydrate the FULL reply text of ONE sub-agent.
 * @returns '' when the text is nowhere to be found (fail-open).
 */
export async function hydrateReplyText(event: PeerReplyEnvelopeEvent): Promise<string> {
  if (event.text && event.text.trim()) return event.text;
  const disk = fromDisk(event.localPath);
  if (disk && disk.trim()) return disk;
  const kb = await fromKb(event.replyKbId);
  return kb ?? '';
}

/** Build the `chat:peerReplyHydrated` message of ONE sub-agent reply. */
export function buildHydratedReplyMessage(
  event: PeerReplyEnvelopeEvent,
  text: string,
): ChatExtToWebviewMessage {
  return {
    type: "chat:peerReplyHydrated",
    parentTabId: event.parentTabId,
    workerTabId: event.tabId,
    role: event.role,
    scope: event.scope,
    round: event.round,
    status: event.status,
    taskKbId: event.taskKbId,
    replyKbId: event.replyKbId,
    verifiedCount: event.verifiedFindingsCount,
    text,
  };
}

/**
 * Subscribe the panel to the inbound reply envelopes.
 * @returns The unsubscribe function (the caller owns the lifecycle).
 */
export function wirePeerReplyHydrationBridge(sendToWebview: SendToWebview): () => void {
  return onPeerReplyEnvelope((event) => {
    void hydrateReplyText(event).then((text) => {
      try {
        sendToWebview(buildHydratedReplyMessage(event, text));
      } catch { /* a dead panel view must never break the runtime */ }
    }).catch(() => { /* hydration failure must never break the runtime */ });
  });
}
