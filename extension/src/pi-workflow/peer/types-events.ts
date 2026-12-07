/**
 * SA4E-369 — peer BUS EVENT payloads: the inbound badge, the settled turn,
 * the progress notification and the live tool activity.
 * (Split out of types.ts — "separate models" rule, TDD §4.2.)
 */
import type { ToolLiveEvent } from '../pi-event-mapper.js';
import type { SubagentReplyEnvelope } from './models/claim-check-envelope.js';

/**
 * SA4E-445 Z5: payload of the bus event `peer:reply-envelope` — the
 * host-stamped inbound envelope of ONE sub-agent reply. The UI bridge
 * hydrates the FULL text from it (RAM → local disk → `mem_get`) so the user
 * always sees the whole report + a 1-click jump to the child tab.
 */
export type PeerReplyEnvelopeEvent = SubagentReplyEnvelope & {
  /** The reply text as the host still holds it in RAM (the fastest source). */
  text?: string;
};

/** Payload of the bus event `peer:inbound` (UI badge/transcript attribution). */
export interface PeerInboundEvent {
  tabId: string;
  fromTabId: string;
  taskId: string;
  agentName: string;
  /** First line of the task message — receiving-tab transcript preview (AC4). */
  preview: string;
  /** SA4E-445: the FULL task message — shown at the top of the receiving tab so
   *  the sub-agent (and the user) can see exactly what it was asked to do. */
  message: string;
  /**
   * SA4E-445 Z5: the claim-check pointer of the persisted brief — the UI
   * shows it as a badge so the user can trace the task in the KB.
   */
  taskKbId?: number | null;
}

/**
 * Payload of the bus event `peer:turn-settled` — the receiving tab's auto-run
 * turn reached a terminal state (receiving-tab transcript reply row, AC4).
 */
export interface PeerTurnSettledEvent {
  /** Receiving tab (where the reply row renders). */
  tabId: string;
  taskId: string;
  /** true = completed (text carries the reply), false = failed (error). */
  ok: boolean;
  text?: string;
  error?: { code: string; message: string };
}

/** Payload of the bus event `peer:progress` (background/headless status notification). */
export interface PeerProgressEvent {
  tabId: string;
  workerTabId?: string;
  role: string;
  title?: string;
  message: string;
}

/**
 * SA4E-445 FIX: payload of the bus event `peer:context` — the CONTEXT USAGE
 * of ONE worker tab.
 *
 * ROOT CAUSE of the "worker tab shows 0 tokens" defect: the chat panel's
 * per-tab context gauge was fed ONLY by the panel's own turn path
 * (`updateContextUsageAfterTurn` → `tab:contextUpdate` for `getTabId()`).
 * A worker (peer) tab runs in its OWN session host and never goes through
 * that path, so its `tokenCount` stayed 0 forever — while the coordinator
 * showed 5.399/16.384 and the worker was dying of TOKEN_HEADROOM.
 */
export interface PeerContextEvent {
  /** The WORKER tab whose context is reported. */
  tabId: string;
  /** The approximate context size of the worker session (tokens). */
  tokenCount: number;
  /** The worker's real context window (tokens). */
  maxTokens: number;
}

/**
 * SA4E-445: payload of the bus event `peer:tool-live` — a worker's live tool
 * activity (start/end). The peer-inbound bridge forwards it to the webview as
 * chat:toolCall / chat:toolCallUpdate stamped with the WORKER tab id, so the
 * sub-agent transcript shows (and exports) the same tool blocks as a main
 * chat turn. Without this, worker turns ran real tools but the tab only ever
 * received the task + final reply rows ("0 tool calls" in exports).
 */
export interface PeerToolLiveEvent {
  /** Worker tab that produced the tool activity. */
  tabId: string;
  event: ToolLiveEvent;
}
