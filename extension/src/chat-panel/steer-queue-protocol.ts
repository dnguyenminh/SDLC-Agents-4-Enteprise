/**
 * SA4E-482 — Canonical protocol types & bounds for Mid-Turn Steer and FIFO Message Queue.
 * Resolves OI-01: canonical names are `chat:cancelSteer`, `moved_to_queue`, `not_injected`.
 */

import type { ContextItem, AttachmentItem } from "./message-protocol";

export const MAX_STEER_PER_TURN = 10;
export const MAX_QUEUE_PER_TAB = 20;
/** SEC-09: allow fallback promotion of up to MAX_STEER_PER_TURN steers onto a full queue. */
export const MAX_QUEUE_FALLBACK_CEILING = MAX_QUEUE_PER_TAB + MAX_STEER_PER_TURN;
export const MAX_TEXT_LENGTH = 50_000;
export const MAX_CONTEXT_ITEMS_PER_ITEM = 20;
export const MAX_ATTACHMENTS_PER_ITEM = 5;
export const MAX_IMAGE_BASE64_BYTES = 5 * 1024 * 1024;
export const MAX_ATTACHMENT_NAME_LENGTH = 200;

export type SteerDeliveryStatus =
  | "pending"
  | "injected"
  | "moved_to_queue"
  | "cancelled"
  | "not_injected";

export type QueueItemStatus =
  | "queued"
  | "editing"
  | "starting"
  | "running"
  | "completed"
  | "cancelled"
  | "paused";

export type QueueRunState = "active" | "paused";
export type QueuePauseReason = "user" | "stopped" | "error";
export type TurnCompletionReason = "normal" | "user_stop" | "fatal_error";

export type SteerQueueErrorCode =
  | "QUEUE_ITEM_ALREADY_STARTED"
  | "NO_ACTIVE_TURN"
  | "STEER_CANCEL_TOO_LATE"
  | "TAB_READONLY"
  | "QUEUE_FULL"
  | "STEER_BUFFER_FULL"
  | "INVALID_PAYLOAD"
  | "INVALID_REORDER_INDEX"
  | "STEER_INJECT_FAILED";

/** SEC-03: metadata-only attachment projection sent across IPC (never includes full base64 uri). */
export interface AttachmentSummary {
  name: string;
  type: string;
  size: number;
}

export interface QueueItemSummary {
  id: string;
  tabId: string;
  text: string;
  context?: ContextItem[];
  attachments?: AttachmentSummary[];
  status: QueueItemStatus;
  source: "user" | "steer_fallback";
  enqueuedAt: string;
}

export type ChatSteerQueueInboundMessage =
  | { type: "chat:steerMessage"; steerId: string; tabId: string; text: string; context?: ContextItem[]; attachments?: AttachmentItem[] }
  | { type: "chat:cancelSteer"; steerId: string; tabId: string }
  | { type: "chat:queueAdd"; tabId: string; text: string; context?: ContextItem[]; attachments?: AttachmentItem[] }
  | { type: "chat:queueUpdate"; tabId: string; itemId: string; text: string; context?: ContextItem[]; attachments?: AttachmentItem[] }
  | { type: "chat:queueRemove"; tabId: string; itemId: string }
  | { type: "chat:queueReorder"; tabId: string; itemId: string; toIndex: number }
  | { type: "chat:queueSendNext"; tabId: string; itemId: string }
  | { type: "chat:queuePause"; tabId: string }
  | { type: "chat:queueResume"; tabId: string }
  | { type: "chat:queueClear"; tabId: string };

export type ChatSteerQueueOutboundMessage =
  | {
      type: "chat:steerStatus";
      tabId: string;
      steerId: string;
      status: SteerDeliveryStatus;
      reason?: string;
      errorCode?: SteerQueueErrorCode;
      movedQueueItemId?: string;
      updatedAt: string;
    }
  | {
      type: "chat:queueState";
      tabId: string;
      status: QueueRunState;
      pauseReason?: QueuePauseReason;
      items: QueueItemSummary[];
      activeItemId?: string;
      errorCode?: SteerQueueErrorCode;
      errorMessage?: string;
    };
