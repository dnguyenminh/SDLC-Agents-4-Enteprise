/**
 * ChatPanelProvider — SA4E-391 Bug 1 origin-tab stamping (cross-tab leak fix).
 * Extracted from ChatPanelProvider.sendToWebview; behavior + comments preserved.
 *
 * The ADAPTER stamps originTabId at the source of every turn event, pinned to
 * the tab that PRODUCED the turn — that stamp is authoritative and is NEVER
 * overwritten here. The fallbacks only serve LEGACY event paths that reach the
 * host without an origin, keyed by the event's OWN identity (streamId / tool
 * call id) so a late event can never be re-stamped with a DIFFERENT turn's tab.
 */

import { ChatExtToWebviewMessage } from "../message-protocol";

/** Peer-capable protocol messages that carry an originTabId. */
const PROTOCOL_TYPES = [
  "chat:streamChunk", "chat:streamComplete", "chat:toolCall", "chat:toolCallUpdate",
  "chat:toolApprovalPending", "chat:error", "chat:engineEvent", "chat:engineResync",
];

/** Mutable view of a protocol message used for origin stamping. */
interface StampedMessage {
  originTabId?: string;
  streamId?: string;
  id?: string;
  toolCall?: { id?: string };
}

/** Identity pair used to pin an event's fallback origin to its own turn. */
interface EventIds {
  streamId?: string;
  toolId?: string;
}

/** Per-stream / per-tool-call origin memory + the last submitting tab hint. */
export class OriginTabStamper {
  private readonly streamTurnTabId = new Map<string, string>();
  private readonly toolCallTabId = new Map<string, string>();
  private turnTabId: string | undefined;

  /** A user message starts a turn — remember the tab the webview stamped on it. */
  noteUserMessage(tabId: string | undefined): void {
    this.turnTabId = tabId;
  }

  /** The tab of the most recent user message (programmatic tab resolution). */
  currentTurnTabId(): string | undefined {
    return this.turnTabId;
  }

  /** Stamp a fallback originTabId on unstamped legacy events (mutates in place). */
  stamp(msg: ChatExtToWebviewMessage): void {
    if (!PROTOCOL_TYPES.includes(msg.type)) return;
    const typed = msg as unknown as StampedMessage;
    const ids = eventIdsOf(msg.type, typed);
    if (!typed.originTabId) typed.originTabId = this.resolveFallbackOrigin(ids.streamId, ids.toolId);
    this.rememberOrigin(msg.type, ids, typed.originTabId);
  }

  /** Remember / clean up per-identity origins so follow-ups resolve to the SAME tab. */
  private rememberOrigin(type: string, ids: EventIds, origin: string | undefined): void {
    if (ids.streamId && origin) this.streamTurnTabId.set(ids.streamId, origin);
    if (ids.toolId && origin && type === "chat:toolCall") this.toolCallTabId.set(ids.toolId, origin);
    if (type === "chat:streamComplete" && ids.streamId) this.streamTurnTabId.delete(ids.streamId);
    if (type === "chat:toolCallUpdate" && ids.toolId) this.toolCallTabId.delete(ids.toolId);
  }

  /**
   * Last-resort origin for an unstamped tab-scoped event (legacy paths only).
   * Prefers the event's own identity mapping (stream / tool call) over the
   * global "last submitting tab" hint, so a late event stays with its turn.
   */
  private resolveFallbackOrigin(streamId?: string, toolId?: string): string | undefined {
    const streamTabId = streamId ? this.streamTurnTabId.get(streamId) : undefined;
    if (streamTabId) return streamTabId;
    const toolTabId = toolId ? this.toolCallTabId.get(toolId) : undefined;
    if (toolTabId) return toolTabId;
    return this.turnTabId;
  }
}

/** The event's own identity: streamId for stream events, tool-call id for tool events. */
function eventIdsOf(type: string, typed: StampedMessage): EventIds {
  const streamId = typed.streamId;
  const toolId = typed.toolCall?.id ?? (type === "chat:toolCallUpdate" ? typed.id : undefined);
  return { streamId, toolId };
}