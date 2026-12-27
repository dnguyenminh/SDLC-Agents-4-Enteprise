/**
 * SA4E-482 — Per-tab FIFO managed message queue (single source of truth).
 * Enforces SEC-03 (no base64 in snapshots), SEC-05 (integer reorder check),
 * SEC-07 (try/finally lock cleanup + disposeTab cleanup), SEC-09 (fallback ceiling).
 */

import { randomUUID } from "node:crypto";
import type {
  AttachmentItem, ChatExtToWebviewMessage, ContextItem, QueueItemSummary,
  QueuePauseReason, QueueRunState, SteerQueueErrorCode, TurnCompletionReason,
} from "./message-protocol";
import { MAX_QUEUE_FALLBACK_CEILING, MAX_QUEUE_PER_TAB } from "./steer-queue-protocol";
import type { FallbackSteerInput } from "./turn-steer-buffer";
import { type QueueItem, summarizeQueueItem, validateQueuePayload } from "./turn-queue-validation";

export type { QueueItem };

interface TabQueueState {
  status: QueueRunState;
  pauseReason?: QueuePauseReason;
  items: QueueItem[];
  activeItemId?: string;
}

export interface QueueMutationResult {
  ok: boolean;
  itemId?: string;
  errorCode?: SteerQueueErrorCode;
  errorMessage?: string;
}

export interface QueuePatch {
  text: string;
  context?: ContextItem[];
  attachments?: AttachmentItem[];
}

export class TurnQueueManager {
  private readonly tabs = new Map<string, TabQueueState>();
  private readonly startingIds = new Set<string>();

  constructor(private readonly emit: (msg: ChatExtToWebviewMessage) => void) {}

  enqueue(tabId: string, text: string, context?: ContextItem[], attachments?: AttachmentItem[]): QueueMutationResult {
    const invalid = validateQueuePayload(tabId, text, context, attachments);
    if (invalid) return this.fail(tabId, invalid.errorCode, invalid.errorMessage);
    const state = this.ensureTab(tabId);
    if (state.items.length >= MAX_QUEUE_PER_TAB) {
      return this.fail(tabId, "QUEUE_FULL", `Queue is full (max ${MAX_QUEUE_PER_TAB} items)`);
    }
    const item = this.makeItem(tabId, text, context, attachments, "user", state.status);
    state.items.push(item);
    this.emitState(tabId);
    return { ok: true, itemId: item.id };
  }

  /** SEC-09: promote un-drained steers to head in FIFO order [S1, S2] up to ceiling 30. */
  prependFallbackItems(tabId: string, steers: FallbackSteerInput[]): string[] {
    if (!tabId?.trim() || steers.length === 0) return [];
    const state = this.ensureTab(tabId);
    const room = Math.max(0, MAX_QUEUE_FALLBACK_CEILING - state.items.length);
    const created = steers.slice(0, room).map((s) =>
      this.makeItem(tabId, s.text, s.context, s.attachments, "steer_fallback", state.status),
    );
    state.items.unshift(...created);
    this.emitState(tabId);
    return created.map((c) => c.id);
  }

  update(tabId: string, itemId: string, patch: QueuePatch): QueueMutationResult {
    const state = this.ensureTab(tabId);
    if (this.isLocked(state, itemId)) return this.fail(tabId, "QUEUE_ITEM_ALREADY_STARTED", "Item already started executing");
    const item = state.items.find((i) => i.id === itemId);
    if (!item) return this.fail(tabId, "QUEUE_ITEM_ALREADY_STARTED", "Item already started or removed");
    const invalid = validateQueuePayload(tabId, patch.text, patch.context, patch.attachments ?? item.attachments);
    if (invalid) return this.fail(tabId, invalid.errorCode, invalid.errorMessage);
    item.text = patch.text;
    if (patch.context !== undefined) item.context = patch.context;
    if (patch.attachments !== undefined) item.attachments = patch.attachments;
    this.emitState(tabId);
    return { ok: true, itemId };
  }

  remove(tabId: string, itemId: string): QueueMutationResult {
    const state = this.ensureTab(tabId);
    if (this.isLocked(state, itemId)) return this.fail(tabId, "QUEUE_ITEM_ALREADY_STARTED", "Item already started executing");
    const idx = state.items.findIndex((i) => i.id === itemId);
    if (idx === -1) return this.fail(tabId, "QUEUE_ITEM_ALREADY_STARTED", "Item already started or removed");
    state.items.splice(idx, 1);
    this.emitState(tabId);
    return { ok: true, itemId };
  }

  reorder(tabId: string, itemId: string, toIndex: number): QueueMutationResult {
    const state = this.ensureTab(tabId);
    if (this.isLocked(state, itemId)) return this.fail(tabId, "QUEUE_ITEM_ALREADY_STARTED", "Item already started executing");
    // SEC-05: reject NaN, Infinity, and fractional indices before bounds check.
    if (!Number.isInteger(toIndex) || toIndex < 0 || toIndex >= state.items.length) {
      return this.fail(tabId, "INVALID_REORDER_INDEX", "Invalid target queue position");
    }
    const idx = state.items.findIndex((i) => i.id === itemId);
    if (idx === -1) return this.fail(tabId, "QUEUE_ITEM_ALREADY_STARTED", "Item already started or removed");
    if (idx !== toIndex) {
      const [moved] = state.items.splice(idx, 1);
      state.items.splice(toIndex, 0, moved);
    }
    this.emitState(tabId);
    return { ok: true, itemId };
  }

  /** Idempotent promotion to queue head (double-click safe). */
  sendNext(tabId: string, itemId: string): QueueMutationResult { return this.reorder(tabId, itemId, 0); }

  pause(tabId: string, reason: QueuePauseReason = "user"): void {
    const state = this.ensureTab(tabId);
    state.status = "paused";
    state.pauseReason = reason;
    for (const item of state.items) item.status = "paused";
    this.emitState(tabId);
  }

  resume(tabId: string): QueueItem | undefined {
    const state = this.ensureTab(tabId);
    state.status = "active";
    state.pauseReason = undefined;
    for (const item of state.items) item.status = "queued";
    this.emitState(tabId);
    return state.items[0];
  }

  clear(tabId: string): void {
    this.ensureTab(tabId).items = [];
    this.emitState(tabId);
  }

  /** Auto-dequeue only on normal completion; pause & retain items on stop or fatal error. */
  tryDequeueNext(tabId: string, completionReason: TurnCompletionReason): QueueItem | undefined {
    const state = this.ensureTab(tabId);
    state.activeItemId = undefined;
    if (completionReason === "user_stop") { this.pause(tabId, "stopped"); return undefined; }
    if (completionReason === "fatal_error") { this.pause(tabId, "error"); return undefined; }
    if (state.status !== "active" || state.items.length === 0) { this.emitState(tabId); return undefined; }
    const head = state.items[0];
    this.startingIds.add(head.id);
    try {
      head.status = "starting";
      state.items.shift();
      state.activeItemId = head.id;
      this.emitState(tabId);
      head.status = "running";
      return head;
    } finally {
      // SEC-07: always release lock even if emitState throws synchronously.
      this.startingIds.delete(head.id);
    }
  }

  getState(tabId: string): { status: QueueRunState; pauseReason?: QueuePauseReason; items: QueueItemSummary[]; activeItemId?: string } {
    const state = this.tabs.get(tabId);
    if (!state) return { status: "active", items: [] };
    return {
      status: state.status,
      ...(state.pauseReason ? { pauseReason: state.pauseReason } : {}),
      items: state.items.map(summarizeQueueItem),
      ...(state.activeItemId ? { activeItemId: state.activeItemId } : {}),
    };
  }

  disposeTab(tabId: string): void {
    const state = this.tabs.get(tabId);
    if (state) {
      for (const item of state.items) this.startingIds.delete(item.id);
      if (state.activeItemId) this.startingIds.delete(state.activeItemId);
    }
    this.tabs.delete(tabId);
  }

  private isLocked(state: TabQueueState, itemId: string): boolean {
    return this.startingIds.has(itemId) || state.activeItemId === itemId;
  }

  private makeItem(tabId: string, text: string, context: ContextItem[] | undefined, attachments: AttachmentItem[] | undefined, source: "user" | "steer_fallback", runState: QueueRunState): QueueItem {
    return { id: randomUUID(), tabId, text, context, attachments, status: runState === "paused" ? "paused" : "queued", source, enqueuedAt: new Date().toISOString() };
  }

  private ensureTab(tabId: string): TabQueueState {
    let state = this.tabs.get(tabId);
    if (!state) { state = { status: "active", items: [] }; this.tabs.set(tabId, state); }
    return state;
  }

  private fail(tabId: string, errorCode: SteerQueueErrorCode, errorMessage: string): QueueMutationResult {
    this.emit({ type: "chat:queueState", tabId, ...this.getState(tabId), errorCode, errorMessage });
    return { ok: false, errorCode, errorMessage };
  }

  private emitState(tabId: string): void {
    this.emit({ type: "chat:queueState", tabId, ...this.getState(tabId) });
  }
}
