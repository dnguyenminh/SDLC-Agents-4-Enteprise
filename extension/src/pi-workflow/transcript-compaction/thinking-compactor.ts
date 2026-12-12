/**
 * Thinking & Evicted Context Compactor:
 * 1. Extracts key points (file:line refs, verified facts/findings, ruled-out dead ends)
 *    from raw thinking blocks and evicted tool outputs.
 * 2. Offloads the raw content to the Session Temp KB (`TempKbCompactionStore`).
 * 3. Produces a compact Key-Points Digest (~50-120 tokens) to keep in the active context.
 */
import type { Message } from '@earendil-works/pi-ai';
import type { ThinkingKeyPoints } from '../session-host/models/temp-kb-compaction.js';
import {
  getOrCreateTempKbStore,
  hashCompactionKey,
} from '../session-host/temp-kb-compaction-store.js';
import { extractThinkingKeyPoints } from './thinking-key-points.js';

export { extractThinkingKeyPoints };

export interface ThinkingCompactionOptions {
  sessionId?: string;
  workspaceRoot?: string;
  /** Retain compact Key-Points Digest in assistant text blocks when key points exist. */
  retainDigestInContext?: boolean;
}

/**
 * Put the key-points digest into the blocks of an assistant message.
 *
 * SA4E-445 / A9: the digest must NEVER be appended to a visible answer block.
 * The `[THINKING DIGEST → TempKB#tkb-*]` line sat in the assistant TEXT of
 * the conversation history, a 16K model copied the pattern as its answer
 * format and printed 48 fake digests in the next turn (tab 73309d23 msg #129).
 * The digest is therefore only kept when the assistant message has NO
 * visible content at all (no text, no tool call) — otherwise the compacted
 * thinking is simply dropped.
 */
function injectDigestIntoBlocks(
  blocks: ReadonlyArray<Record<string, unknown>>,
  digestLine: string,
): Array<Record<string, unknown>> {
  const out = blocks.map((b) => ({ ...b }));
  const hasVisible = out.some((b) => b.type === 'text' || b.type === 'toolCall');
  if (hasVisible) return out;
  return [{ type: 'text', text: digestLine }, ...out];
}

/** True when the assistant message already carries visible content. */
function hasVisibleContent(blocks: ReadonlyArray<Record<string, unknown>>): boolean {
  return blocks.some((b) => b?.type === 'text' || b?.type === 'toolCall');
}

/** The compaction context of one call (the store + the digest policy + the counters). */
interface CompactContext {
  store: ReturnType<typeof getOrCreateTempKbStore> | undefined;
  retain: boolean;
  /** How many thinking blocks were stripped. */
  stripped: number;
  /** How many items were offloaded into the Temp KB. */
  offloaded: number;
}

/** The thinking blocks of a message (and how many were stripped). */
function extractThinking(blocks: Array<Record<string, unknown>>): { texts: string[]; stripped: number } {
  const texts: string[] = [];
  let stripped = 0;
  for (const b of blocks) {
    if (b?.type !== 'thinking') continue;
    stripped++;
    const t = String(b.thinking ?? b.text ?? '').trim();
    if (t) texts.push(t);
  }
  return { texts, stripped };
}

/** Offload the thinking of one message into the Temp KB. */
function offloadThinking(combined: string, kp: ThinkingKeyPoints, idx: number, ctx: CompactContext): string {
  if (!ctx.store) return 'tkb';
  const hasPoints = kp.fileLineRefs.length > 0 || kp.verifiedFacts.length > 0 || kp.deadEnds.length > 0;
  if (!hasPoints && combined.length < 80) return 'tkb';
  const entry = ctx.store.offload({
    sessionId: ctx.store.sessionId,
    workspaceRoot: ctx.store.workspaceRoot,
    sourceKey: hashCompactionKey('thinking', combined),
    kind: 'thinking',
    turnIndex: idx,
    rawContent: combined,
    digest: kp.digest || combined.slice(0, 180),
    fileLineRefs: kp.fileLineRefs,
    verifiedFacts: kp.verifiedFacts,
    deadEnds: kp.deadEnds,
  });
  ctx.offloaded += 1;
  return entry.id;
}

/** Keep the digest ONLY when the assistant message has no visible content (SA4E-445 / A9). */
function keepDigest(
  kept: Array<Record<string, unknown>>, entryId: string, kp: ThinkingKeyPoints,
  hadVisible: boolean, ctx: CompactContext,
): Array<Record<string, unknown>> {
  const hasPoints = kp.fileLineRefs.length > 0 || kp.verifiedFacts.length > 0 || kp.deadEnds.length > 0;
  if (!ctx.retain || !hasPoints || !kp.digest || hadVisible) {
    return kept.length > 0 ? kept : [{ type: 'text', text: '' }];
  }
  // The digest is injected BEFORE the empty-block fallback: the fallback is a
  // visible text block and would suppress the digest.
  const withDigest = injectDigestIntoBlocks(kept, `[THINKING DIGEST → TempKB#${entryId}] ${kp.digest}`);
  return withDigest.length > 0 ? withDigest : [{ type: 'text', text: '' }];
}

/** Compact ONE assistant message (the thinking is offloaded, the digest is optional). */
function compactMessage(msg: Message, idx: number, ctx: CompactContext): Message {
  if ((msg as { role?: unknown }).role !== 'assistant') return msg;
  const content = (msg as { content?: unknown }).content;
  if (!Array.isArray(content)) return msg;
  const blocks = content as Array<Record<string, unknown>>;
  const { texts, stripped } = extractThinking(blocks);
  if (texts.length === 0) return msg;
  ctx.stripped += stripped;
  const combined = texts.join('\n');
  const kp = extractThinkingKeyPoints(combined);
  const entryId = offloadThinking(combined, kp, idx, ctx);
  // SA4E-445 / A9: the digest is only safe when the assistant message has
  // no visible content — the original (pre-strip) blocks decide that.
  const hadVisible = hasVisibleContent(blocks);
  const kept = blocks.filter((b) => b?.type !== 'thinking');
  const finalBlocks = keepDigest(kept, entryId, kp, hadVisible, ctx);
  return { ...msg, content: finalBlocks } as unknown as Message;
}

/**
 * Strips historical `{ type: 'thinking' }` blocks while offloading their full content
 * into the Session Temp KB and optionally keeping a compact Key-Points Digest in context.
 */
export function compactHistoricalThinkingToTempKb(
  messages: ReadonlyArray<Message>,
  opts: ThinkingCompactionOptions = {},
): { messages: Message[]; strippedCount: number; offloadedCount: number } {
  const ctx: CompactContext = {
    store: opts.sessionId ? getOrCreateTempKbStore(opts.sessionId, opts.workspaceRoot) : undefined,
    retain: opts.retainDigestInContext ?? Boolean(opts.sessionId),
    stripped: 0,
    offloaded: 0,
  };
  const out = messages.map((msg, idx) => compactMessage(msg, idx, ctx));
  return { messages: out, strippedCount: ctx.stripped, offloadedCount: ctx.offloaded };
}

// The evicted-tool offload lives in its own module (one concern per file);
// it is re-exported here so the existing import sites keep working.
export { offloadEvictedToolsToTempKb } from './thinking-evicted-tools.js';
