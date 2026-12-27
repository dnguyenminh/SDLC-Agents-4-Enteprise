/**
 * SA4E-482 — Attachment normalization & security validation (OI-03, OI-05, SEC-02, SEC-03).
 * Enforces raster MIME allowlist (rejects image/svg+xml), count/byte caps, and workspace path containment.
 */

import * as path from "node:path";
import type { AttachmentItem, ContextItem, AttachmentSummary } from "./message-protocol";
import {
  MAX_ATTACHMENTS_PER_ITEM,
  MAX_ATTACHMENT_NAME_LENGTH,
  MAX_IMAGE_BASE64_BYTES,
} from "./steer-queue-protocol";

export interface TurnImage {
  data: string;
  mimeType: string;
}

/** SEC-02: safe raster image MIME types only (explicitly excludes image/svg+xml). */
const ALLOWED_IMAGE_MIMES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const DATA_IMAGE_RE = /^data:([^;]+);base64,([A-Za-z0-9+/=\s]+)$/;

/** Strip ASCII control chars / newlines and clamp filename length. */
export function sanitizeAttachmentName(name: string): string {
  const cleaned = String(name ?? "").replace(/[\u0000-\u001F\u007F]+/g, " ").trim();
  return cleaned.slice(0, MAX_ATTACHMENT_NAME_LENGTH) || "attachment";
}

/** SEC-02: verify a candidate non-image file path stays strictly inside workspaceRoot. */
export function isPathWithinWorkspace(candidate: string, workspaceRoot: string): boolean {
  if (!candidate || !workspaceRoot) return false;
  const resolvedRoot = path.resolve(workspaceRoot);
  const resolvedTarget = path.resolve(resolvedRoot, candidate);
  const rel = path.relative(resolvedRoot, resolvedTarget);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

/** Extract validated base64 raster images for vision-capable turns. */
export function extractTurnImages(attachments?: AttachmentItem[]): TurnImage[] | undefined {
  if (!attachments?.length) return undefined;
  const images: TurnImage[] = [];
  for (const att of attachments.slice(0, MAX_ATTACHMENTS_PER_ITEM)) {
    const match = DATA_IMAGE_RE.exec(att.uri ?? "");
    if (!match) continue;
    const uriMime = match[1].toLowerCase();
    if (!ALLOWED_IMAGE_MIMES.has(uriMime) || uriMime !== String(att.type ?? "").toLowerCase()) continue;
    if (match[2].length > MAX_IMAGE_BASE64_BYTES) continue;
    images.push({ mimeType: uriMime, data: match[2] });
  }
  return images.length > 0 ? images : undefined;
}

/** Convert non-image attachments to safe ContextItem refs (OI-03, SEC-02). */
export function extractFileContextRefs(
  attachments?: AttachmentItem[],
  workspaceRoot?: string,
): ContextItem[] {
  if (!attachments?.length) return [];
  const refs: ContextItem[] = [];
  for (const att of attachments.slice(0, MAX_ATTACHMENTS_PER_ITEM)) {
    const attType = String(att.type ?? "").toLowerCase();
    if (attType.startsWith("image/") && attType !== "image/svg+xml") continue;
    const safeName = sanitizeAttachmentName(att.name);
    const hasSafePath = !!att.uri && !att.uri.startsWith("data:") && !!workspaceRoot
      && isPathWithinWorkspace(att.uri, workspaceRoot);
    refs.push(hasSafePath
      ? { type: "file", label: safeName, path: att.uri }
      : { type: "file", label: safeName, content: `[Attached file: ${safeName} (${attType || "application/octet-stream"}, ${Number(att.size) || 0} bytes)]` });
  }
  return refs;
}

/** SEC-03: strip base64 URI payloads before sending queue state over IPC. */
export function summarizeAttachments(attachments?: AttachmentItem[]): AttachmentSummary[] | undefined {
  if (!attachments?.length) return undefined;
  return attachments.slice(0, MAX_ATTACHMENTS_PER_ITEM).map((att) => ({
    name: sanitizeAttachmentName(att.name),
    type: String(att.type ?? "application/octet-stream"),
    size: Number(att.size) || 0,
  }));
}

export function hasContent(text: string, attachments?: AttachmentItem[]): boolean {
  return String(text ?? "").trim().length > 0 || (attachments?.length ?? 0) > 0;
}

/** OI-05: safe non-blocking default for imagesForDelegationOnly. */
export function resolveDelegationOnly(_tabId: string | undefined, images: TurnImage[] | undefined): boolean {
  return !images || images.length === 0 ? false : false;
}
