/**
 * SA4E-445 BB1 — the ROLE-ALTERNATION repair of the pruned transcript.
 *
 * Pinning the anchor (`turns[0]`) means the pruner can now leave a user
 * message directly in front of the next user message: the wire format
 * forbids back-to-back user messages (`assertValidWireStructure`).
 *
 * The repair MERGES the two user messages (the anchor text + the follow-up)
 * instead of dropping either of them: the task identity must survive.
 */
import type { Message } from '@earendil-works/pi-ai';
import { flattenContent } from './messages.js';

/** The text of a message content (string | content blocks). */
function textOf(msg: Message): string {
  return flattenContent((msg as { content?: unknown }).content);
}

/** The content blocks of a message (an empty list for a string content). */
function blocksOf(msg: Message): Array<{ type?: string; text?: string }> {
  const content = (msg as { content?: unknown }).content;
  if (!Array.isArray(content)) return [];
  return content as Array<{ type?: string; text?: string }>;
}

/** The NON-text blocks of a message (the images — they must survive the merge). */
function mediaBlocksOf(msg: Message): Array<{ type?: string; text?: string }> {
  return blocksOf(msg).filter((x) => x?.type && x.type !== 'text');
}

/**
 * Merge two user messages (the anchor must not become a back-to-back user run).
 *
 * SA4E-445 PHẦN 11 (EE9) — THE LOST IMAGE:
 *   the old code flattened `b` into text and kept ONLY the blocks of `a`, so
 *   an image attached to the follow-up message was DROPPED by the merge.
 *
 * SA4E-445 PHẦN 12 (FF5) — THE LOST TEXT:
 *   when `a` carried only images (no text block), the merge returned the
 *   blocks of `a` and dropped the merged TEXT — the follow-up's words
 *   vanished from the transcript. The text is now prepended as a block.
 */
function mergeUserMessages(a: Message, b: Message): Message {
  const merged = `${textOf(a)}\n\n${textOf(b)}`;
  const content = (a as { content?: unknown }).content;
  const media = mediaBlocksOf(b);
  if (typeof content === 'string') {
    if (media.length === 0) return { ...a, content: merged } as Message;
    return { ...a, content: [{ type: 'text', text: merged }, ...media] } as Message;
  }
  if (!Array.isArray(content)) return { ...a, content: merged } as Message;
  const blocks = content as Array<{ type?: string; text?: string }>;
  const firstText = blocks.findIndex((x) => x?.type === 'text');
  if (firstText < 0) {
    const head = merged.trim() ? [{ type: 'text', text: merged }] : [];
    return { ...a, content: [...head, ...blocks, ...media] } as Message;
  }
  const next = blocks.map((x, i) => (i === firstText ? { ...x, text: merged } : x));
  return { ...a, content: [...next, ...media] } as Message;
}

/** SA4E-445 BB1 — merge consecutive user messages (role alternation). */
export function mergeConsecutiveUserMessages(messages: Message[]): Message[] {
  const out: Message[] = [];
  for (const msg of messages) {
    const prev = out[out.length - 1];
    const isUser = (msg as { role?: string }).role === 'user';
    const prevUser = !!prev && (prev as { role?: string }).role === 'user';
    if (isUser && prevUser) {
      out[out.length - 1] = mergeUserMessages(prev!, msg);
      continue;
    }
    out.push(msg);
  }
  return out;
}
