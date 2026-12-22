/**
 * SA4E-445 BB1 — the ROOT ANCHOR of a compacted transcript.
 *
 * LIVE EVIDENCE (session `75098fd8`, 2026-11-30): `dropOlderTurns` deleted
 * `turns[0]` FIRST — the turn that carries the `[AUTO-DELEGATION]` plan of the
 * coordinator and the task brief of a worker. The coordinator's input token
 * count fell from 6.656 to 396 and the worker's forced turn to 79 tokens:
 * both forgot the task and started inventing file paths (`kiro/src/...`,
 * `backend/src/routes/payment.ts`).
 *
 * The anchor is the FIRST user message of the transcript. It is NEVER deleted;
 * when the history is still over budget it is COMPACTED (the identity lines
 * survive, the bulk is dropped) — never emptied.
 */
import type { Message } from '@earendil-works/pi-ai';
import { flattenContent } from './messages.js';

/** The fraction of the history budget the anchor may occupy after compaction. */
export const ANCHOR_BUDGET_RATIO = 0.25;

/** The lines that carry the IDENTITY of the task (they always survive). */
const IDENTITY_LINE_RE =
  /^\s*(\[AUTO-DELEGATION\]|Session date:|##\s*ROUND|YOUR NARROW SCOPE:|REAL FILES IN SCOPE:|YOUR TASK|SCOPE:|WORKER TASK|MISSION|Verified Files \(verbatim|Reply language:)/i;

/** The marker appended when the anchor was compacted. */
const ANCHOR_COMPACTED_MARKER = '[earlier anchor lines compacted]';

/** The options of the anchor compaction. */
export interface AnchorCompactOptions {
  /** The max tokens the anchor may occupy. */
  maxTokens: number;
  /** The token estimator (the caller owns it). */
  estimateTokens: (text: string) => number;
}

/** The identity lines of the anchor (they are kept first). */
function identityLines(lines: readonly string[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (IDENTITY_LINE_RE.test(lines[i]!)) out.push(i);
  }
  return out;
}

/** The head lines that still fit in the remaining budget (the kept ones are skipped). */
function headLines(
  lines: readonly string[], budget: number, estimateTokens: (t: string) => number,
  skip: ReadonlySet<number>,
): number[] {
  const out: number[] = [];
  let left = budget;
  for (let i = 0; i < lines.length; i++) {
    // SA4E-445 PHẦN 11 (EE4): the identity lines are ALREADY paid for — the
    // old code subtracted their cost twice (once for the identity set, once
    // as a head line) and the anchor lost budget it could have used.
    if (skip.has(i)) continue;
    const cost = estimateTokens(lines[i]!);
    if (cost > left) break;
    out.push(i);
    left -= cost;
  }
  return out;
}

/** Keep the identity lines + the head lines, within the budget. */
export function compactAnchorText(text: string, maxTokens: number, estimateTokens: (t: string) => number): string {
  // SA4E-445 PHẦN 11 (EE4) — AN ANCHOR THAT FITS IS NEVER TOUCHED:
  //   the old code appended the marker to EVERY anchor, so the anchor GREW
  //   (the marker is ~30 chars) and the pruner — which compacts the anchor
  //   TWICE — appended the marker TWICE ("[earlier anchor lines compacted]"
  //   twice in a row).
  if (estimateTokens(text) <= maxTokens) return text;
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== ANCHOR_COMPACTED_MARKER);
  const budget = Math.max(1, maxTokens - estimateTokens(ANCHOR_COMPACTED_MARKER));
  const identity = identityLines(lines);
  const keep = new Set<number>(identity);
  let left = budget;
  for (const i of identity) left -= estimateTokens(lines[i]!);
  for (const i of headLines(lines, left, estimateTokens, keep)) keep.add(i);
  if (keep.size === 0) return lines[0] ?? text;
  // Nothing was dropped — the anchor is returned UNCHANGED (no marker).
  if (keep.size >= lines.length) return text;
  const kept = [...keep].sort((a, b) => a - b).map((i) => lines[i]!).join('\n');
  return `${kept}\n${ANCHOR_COMPACTED_MARKER}`;
}

/** Replace the text of a message content (string | content blocks). */
function withText(content: unknown, text: string, msg: Message): Message {
  if (typeof content === 'string') return { ...msg, content: text } as Message;
  if (!Array.isArray(content)) return msg;
  const blocks = content as Array<{ type?: string; text?: string }>;
  const firstText = blocks.findIndex((b) => b?.type === 'text');
  if (firstText < 0) return msg;
  const next = blocks.map((b, i) => (i === firstText ? { ...b, text } : b));
  return { ...msg, content: next } as Message;
}

/** Compact the root anchor message (never empty, never emptied). */
export function compactRootAnchor(msg: Message, opts: AnchorCompactOptions): Message {
  const content = (msg as { content?: unknown }).content;
  const text = flattenContent(content);
  if (!text.trim()) return msg;
  const compacted = compactAnchorText(text, opts.maxTokens, opts.estimateTokens);
  if (compacted === text) return msg;
  return withText(content, compacted, msg);
}
