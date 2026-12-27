/**
 * SA4E-369 AC4 — routes the peer runtime's inbound/turn-settled events into
 * the RECEIVING tab's webview (badge + `[Peer inbound]` transcript prefix row
 * + reply row). Before this bridge the events were emitted on the bus but
 * nobody subscribed — the receiving tab looked completely idle during a peer
 * exchange while its agent was actually auto-running the task (live UAT
 * 2026-10-24: "tab nhận không có gì cả").
 *
 * Same single-slot pattern as peer-approval-bridge (one live subscription,
 * latest panel wins, a dead view never breaks the runtime).
 */
import type { ChatExtToWebviewMessage } from "./message-protocol";
import { onPeerContext, onPeerInbound, onPeerProgress, onPeerThinkingLive, onPeerToolLive, onPeerTurnSettled } from "../pi-workflow/peer/runtime";
import { PeerThinkingLiveEventSchema } from "../pi-workflow/peer/models/peer-thinking-event";
import { logger } from "../logger";
import { forwardToolLiveEvent } from "../pi-workflow/pi-workflow-adapter/tool-live-events";
import { wirePeerActivityBridge } from "./peer-activity-bridge";
import { wirePeerReplyHydrationBridge } from "./peer-reply-hydration-bridge";

type SendToWebview = (msg: ChatExtToWebviewMessage) => void;

/** Handlers already wired — guards repeat registrations across handler builds. */
const wired = new WeakSet<SendToWebview>();
/** Single-slot subscriptions: at most ONE runtime listener per event at any time. */
let activeInbound: { unsub: () => void } | undefined;
let activeSettled: { unsub: () => void } | undefined;
let activeProgress: { unsub: () => void } | undefined;
let activeToolLive: { unsub: () => void } | undefined;
let activeThinkingLive: { unsub: () => void } | undefined;
/** SA4E-445 Z5: the inbound reply hydration (the user sees the FULL text). */
let activeReplyHydrated: { unsub: () => void } | undefined;
/** SA4E-445 FIX: the WORKER tab's context gauge. */
let activeContext: { unsub: () => void } | undefined;

/**
 * SA4E-454 dot 8: the threshold from the REAL percentage (mirrors the
 * tracker's tiers) — was hardcoded "safe", so a worker at 97% still showed
 * green.
 */
function contextThresholdOf(tokenCount: number, maxTokens: number): string {
  if (maxTokens <= 0) return "safe";
  const pct = (tokenCount / maxTokens) * 100;
  if (pct >= 95) return "full";
  if (pct >= 80) return "critical";
  if (pct >= 60) return "warning";
  return "safe";
}

/**
 * SA4E-445 FIX — the WORKER tab's context usage → `tab:contextUpdate`.
 *
 * The panel only ever reported its OWN tab, so a worker tab's gauge stayed
 * at `tokenCount: 0` while the worker was really dying of TOKEN_HEADROOM.
 * The webview applies the payload to `payload.tabId`, so the worker tab now
 * shows the same counter the headroom brake measures.
 */
function wirePeerContext(sendToWebview: SendToWebview): () => void {
  return onPeerContext((event) => {
    try {
      sendToWebview({
        type: "tab:contextUpdate",
        payload: {
          tabId: event.tabId,
          tokenCount: event.tokenCount,
          maxTokens: event.maxTokens,
          percentage: event.maxTokens > 0
            ? Math.min(100, Math.round((event.tokenCount / event.maxTokens) * 100))
            : 0,
          threshold: contextThresholdOf(event.tokenCount, event.maxTokens),
        },
      } as ChatExtToWebviewMessage);
    } catch (err) {
      logger.warn('peer context forward failed', { tabId: event.tabId, error: err instanceof Error ? err.message : String(err) });
    }
  });
}

/**
 * A4: worker reasoning → `chat:streamChunk{eventType:'thinking'}` stamped with
 * the WORKER tab id (the webview already renders thinking blocks per tab).
 * Payload is validated with zod; content is never logged.
 */
function wirePeerThinkingLive(sendToWebview: SendToWebview): () => void {
  return onPeerThinkingLive((event) => {
    const parsed = PeerThinkingLiveEventSchema.safeParse(event);
    if (!parsed.success) { logger.warn('peer thinking event rejected', { issues: parsed.error.issues.length }); return; }
    try {
      sendToWebview({
        type: "chat:streamChunk",
        streamId: `peer-${parsed.data.tabId}`,
        nodeId: "pi",
        eventType: "thinking",
        content: parsed.data.text,
        timestamp: new Date().toISOString(),
        originTabId: parsed.data.tabId,
      } as ChatExtToWebviewMessage);
    } catch (err) {
      logger.warn('peer thinking forward failed', { tabId: parsed.data.tabId, error: err instanceof Error ? err.message : String(err) });
    }
  });
}

/** Forward one `chat:peerInbound` event; a dead panel never breaks the runtime. */
function forwardInbound(sendToWebview: SendToWebview): () => void {
  return onPeerInbound((event) => {
    try {
      sendToWebview({
        type: "chat:peerInbound",
        tabId: event.tabId,
        fromTabId: event.fromTabId,
        fromAgentName: event.agentName,
        taskId: event.taskId,
        preview: event.preview,
        message: event.message,
        taskKbId: event.taskKbId,
      } as ChatExtToWebviewMessage);
    } catch { /* a dead panel view must never break the runtime */ }
  });
}

/** Forward one `chat:peerTurnSettled` event. */
function forwardSettled(sendToWebview: SendToWebview): () => void {
  return onPeerTurnSettled((event) => {
    try {
      sendToWebview({
        type: "chat:peerTurnSettled",
        tabId: event.tabId,
        taskId: event.taskId,
        ok: event.ok,
        text: event.text,
        error: event.error,
        parentTabId: (event as { parentTabId?: string }).parentTabId,
      } as ChatExtToWebviewMessage);
    } catch { /* a dead panel view must never break the runtime */ }
  });
}

/** Forward one `chat:workingStatus` progress event. */
function forwardProgress(sendToWebview: SendToWebview): () => void {
  return onPeerProgress((event) => {
    try {
      sendToWebview({ type: "chat:workingStatus", working: true, label: event.message } as ChatExtToWebviewMessage);
    } catch { /* a dead panel view must never break the runtime */ }
  });
}

/**
 * SA4E-445: worker tool activity → chat:toolCall / chat:toolCallUpdate
 * stamped with the WORKER tab id, so the sub-agent transcript shows and
 * exports the same tool blocks a main chat turn produces.
 */
function forwardToolLive(sendToWebview: SendToWebview): () => void {
  return onPeerToolLive((event) => {
    try {
      forwardToolLiveEvent((msg) => {
        sendToWebview({ ...msg, originTabId: event.tabId } as ChatExtToWebviewMessage);
      }, event.event);
    } catch { /* a dead panel view must never break the runtime */ }
  });
}

/** Latest panel wins — never more than one subscription per event. */
function unsubAllActive(): void {
  activeInbound?.unsub();
  activeSettled?.unsub();
  activeProgress?.unsub();
  activeToolLive?.unsub();
  activeThinkingLive?.unsub();
  activeReplyHydrated?.unsub();
  activeContext?.unsub();
}

export function wirePeerInboundBridge(sendToWebview: SendToWebview): void {
  if (wired.has(sendToWebview)) return;
  wired.add(sendToWebview);
  try {
    unsubAllActive();
    activeInbound = { unsub: forwardInbound(sendToWebview) };
    activeSettled = { unsub: forwardSettled(sendToWebview) };
    activeProgress = { unsub: forwardProgress(sendToWebview) };
    activeToolLive = { unsub: forwardToolLive(sendToWebview) };
    activeThinkingLive = { unsub: wirePeerThinkingLive(sendToWebview) };
    // SA4E-445 FIX: the worker tab's context gauge (`tokenCount: 0` before).
    activeContext = { unsub: wirePeerContext(sendToWebview) };
    // SA4E-445 Z5: the inbound reply envelope → full text for the user.
    activeReplyHydrated = { unsub: wirePeerReplyHydrationBridge(sendToWebview) };
    wirePeerActivityBridge(sendToWebview);
  } catch { /* peer UI must never break the handler construction */ }
}
