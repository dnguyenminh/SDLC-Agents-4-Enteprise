/**
 * SA4E-482 — Shared validation & projection helpers for TurnQueueManager.
 * Extracted to keep turn-queue-manager.ts ≤ 200 lines.
 */

import type {
  AttachmentItem,
  ContextItem,
  QueueItemStatus,
  QueueItemSummary,
  SteerQueueErrorCode,
} from "./message-protocol";
import {
  MAX_ATTACHMENTS_PER_ITEM,
  MAX_CONTEXT_ITEMS_PER_ITEM,
  MAX_TEXT_LENGTH,
} from "./steer-queue-protocol";
import { hasContent, summarizeAttachments } from "./attachment-adapter";

export interface QueueItem {
  id: string;
  tabId: string;
  text: string;
  context?: ContextItem[];
  attachments?: AttachmentItem[];
  status: QueueItemStatus;
  source: "user" | "steer_fallback";
  enqueuedAt: string;
}

export interface QueuePayloadError {
  errorCode: SteerQueueErrorCode;
  errorMessage: string;
}

export function validateQueuePayload(
  tabId: string,
  text: string,
  context?: ContextItem[],
  attachments?: AttachmentItem[],
): QueuePayloadError | undefined {
  if (!tabId?.trim()) return { errorCode: "INVALID_PAYLOAD", errorMessage: "Missing tabId" };
  if (!hasContent(text, attachments)) return { errorCode: "INVALID_PAYLOAD", errorMessage: "Queued message is empty" };
  if (text.length > MAX_TEXT_LENGTH) return { errorCode: "INVALID_PAYLOAD", errorMessage: `Text exceeds ${MAX_TEXT_LENGTH} chars` };
  if ((context?.length ?? 0) > MAX_CONTEXT_ITEMS_PER_ITEM) {
    return { errorCode: "INVALID_PAYLOAD", errorMessage: `Too many context items (max ${MAX_CONTEXT_ITEMS_PER_ITEM})` };
  }
  if ((attachments?.length ?? 0) > MAX_ATTACHMENTS_PER_ITEM) {
    return { errorCode: "INVALID_PAYLOAD", errorMessage: `Too many attachments (max ${MAX_ATTACHMENTS_PER_ITEM})` };
  }
  return undefined;
}

/** SEC-03: never include raw base64 AttachmentItem.uri in outbound queue snapshots. */
export function summarizeQueueItem(item: QueueItem): QueueItemSummary {
  const attSummary = summarizeAttachments(item.attachments);
  return {
    id: item.id, tabId: item.tabId, text: item.text,
    ...(item.context ? { context: item.context } : {}),
    ...(attSummary ? { attachments: attSummary } : {}),
    status: item.status, source: item.source, enqueuedAt: item.enqueuedAt,
  };
}
