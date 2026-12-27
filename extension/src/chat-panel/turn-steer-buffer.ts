/**
 * SA4E-482 — Per-tab FIFO pending steer buffer (single source of truth).
 * Uses synchronous `splice()` so cancel-vs-drain races never double-deliver.
 */

import type {
  AttachmentItem,
  ChatExtToWebviewMessage,
  ContextItem,
  SteerDeliveryStatus,
  SteerQueueErrorCode,
} from "./message-protocol";
import {
  MAX_ATTACHMENTS_PER_ITEM,
  MAX_CONTEXT_ITEMS_PER_ITEM,
  MAX_STEER_PER_TURN,
  MAX_TEXT_LENGTH,
} from "./steer-queue-protocol";
import { hasContent } from "./attachment-adapter";

export interface BufferedSteer {
  steerId: string;
  tabId: string;
  text: string;
  context?: ContextItem[];
  attachments?: AttachmentItem[];
  createdAt: string;
}

export interface SteerMutationResult {
  ok: boolean;
  errorCode?: SteerQueueErrorCode;
  reason?: string;
}

export interface FallbackSteerInput {
  text: string;
  context?: ContextItem[];
  attachments?: AttachmentItem[];
}

export interface DrainedSteersResult {
  steers: BufferedSteer[];
  onInjected: () => void;
  onFailed: (reason?: string) => void;
}

export type SteerStatusEmitter = (msg: ChatExtToWebviewMessage) => void;

export class TurnSteerBuffer {
  private readonly byTab = new Map<string, BufferedSteer[]>();

  constructor(private readonly emit: SteerStatusEmitter) {}

  enqueue(input: Omit<BufferedSteer, "createdAt">): SteerMutationResult {
    const err = this.validateEnqueue(input);
    if (err) {
      this.emitStatus(input.tabId, input.steerId, "not_injected", err.reason, err.errorCode);
      return err;
    }
    const list = this.ensureList(input.tabId);
    list.push({ ...input, createdAt: new Date().toISOString() });
    this.emitStatus(input.tabId, input.steerId, "pending");
    return { ok: true };
  }

  /** Synchronously drain all pending steers for a tab at a safe turn boundary. */
  drainAtSafeBoundary(tabId: string): DrainedSteersResult | undefined {
    const list = this.byTab.get(tabId);
    if (!list || list.length === 0) return undefined;
    const steers = list.splice(0, list.length);
    return {
      steers,
      onInjected: () => {
        for (const s of steers) this.emitStatus(tabId, s.steerId, "injected");
      },
      onFailed: (reason?: string) => {
        for (const s of steers) {
          this.emitStatus(tabId, s.steerId, "not_injected", reason, "STEER_INJECT_FAILED");
        }
      },
    };
  }

  /** Best-effort cancel before safe-boundary drain (atomic via synchronous splice). */
  cancelPending(tabId: string, steerId: string): SteerMutationResult {
    const list = this.byTab.get(tabId);
    const idx = list ? list.findIndex((s) => s.steerId === steerId) : -1;
    if (idx === -1) {
      this.emitStatus(tabId, steerId, "not_injected", "Steer already drained or missing", "STEER_CANCEL_TOO_LATE");
      return { ok: false, errorCode: "STEER_CANCEL_TOO_LATE", reason: "Steer already drained or missing" };
    }
    list!.splice(idx, 1);
    this.emitStatus(tabId, steerId, "cancelled");
    return { ok: true };
  }

  /** Promote un-drained steers in original FIFO order [S1, S2] to queue head on turn exit. */
  drainToQueueHead(
    tabId: string,
    prepend: (tabId: string, items: FallbackSteerInput[]) => string[],
  ): string[] {
    const list = this.byTab.get(tabId);
    if (!list || list.length === 0) return [];
    const leftovers = list.splice(0, list.length);
    const queueIds = prepend(
      tabId,
      leftovers.map((s) => ({ text: s.text, context: s.context, attachments: s.attachments })),
    );
    leftovers.forEach((s, i) => {
      this.emitStatus(tabId, s.steerId, "moved_to_queue", undefined, undefined, queueIds[i]);
    });
    return queueIds;
  }

  pendingCount(tabId: string): number {
    return this.byTab.get(tabId)?.length ?? 0;
  }

  disposeTab(tabId: string): void {
    this.byTab.delete(tabId);
  }

  private validateEnqueue(input: Omit<BufferedSteer, "createdAt">): SteerMutationResult | undefined {
    if (!input.tabId?.trim() || !input.steerId?.trim()) {
      return { ok: false, errorCode: "INVALID_PAYLOAD", reason: "Missing tabId or steerId" };
    }
    if (!hasContent(input.text, input.attachments)) {
      return { ok: false, errorCode: "INVALID_PAYLOAD", reason: "Steer message is empty" };
    }
    if (input.text.length > MAX_TEXT_LENGTH) {
      return { ok: false, errorCode: "INVALID_PAYLOAD", reason: `Text exceeds ${MAX_TEXT_LENGTH} chars` };
    }
    if ((input.context?.length ?? 0) > MAX_CONTEXT_ITEMS_PER_ITEM) {
      return { ok: false, errorCode: "INVALID_PAYLOAD", reason: `Too many context items (max ${MAX_CONTEXT_ITEMS_PER_ITEM})` };
    }
    if ((input.attachments?.length ?? 0) > MAX_ATTACHMENTS_PER_ITEM) {
      return { ok: false, errorCode: "INVALID_PAYLOAD", reason: `Too many attachments (max ${MAX_ATTACHMENTS_PER_ITEM})` };
    }
    const list = this.byTab.get(input.tabId);
    // SEC-10: reject duplicate client-generated steerId while still pending.
    if (list?.some((s) => s.steerId === input.steerId)) {
      return { ok: false, errorCode: "INVALID_PAYLOAD", reason: "Duplicate steerId" };
    }
    if ((list?.length ?? 0) >= MAX_STEER_PER_TURN) {
      return { ok: false, errorCode: "STEER_BUFFER_FULL", reason: `Max ${MAX_STEER_PER_TURN} pending steers per turn` };
    }
    return undefined;
  }

  private ensureList(tabId: string): BufferedSteer[] {
    let list = this.byTab.get(tabId);
    if (!list) {
      list = [];
      this.byTab.set(tabId, list);
    }
    return list;
  }

  private emitStatus(
    tabId: string,
    steerId: string,
    status: SteerDeliveryStatus,
    reason?: string,
    errorCode?: SteerQueueErrorCode,
    movedQueueItemId?: string,
  ): void {
    this.emit({
      type: "chat:steerStatus",
      tabId,
      steerId,
      status,
      ...(reason ? { reason } : {}),
      ...(errorCode ? { errorCode } : {}),
      ...(movedQueueItemId ? { movedQueueItemId } : {}),
      updatedAt: new Date().toISOString(),
    });
  }
}
