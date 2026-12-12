/**
 * SA4E-445 — the MESSAGE helpers of the `mem_search` budget pass.
 *
 * The budget pass (the shape + the hard pass) works on the transcript: it
 * finds the mem results, measures them apart from the chat and replaces their
 * text. The helpers live here so both passes and the eviction share ONE
 * measurement (one concern per file: the repo standard is ≤200 lines/file).
 */
import type { Message } from '@earendil-works/pi-ai';
import { flattenContent } from './messages.js';
import { buildToolNameMap, toolNameOf } from './evidence-compactor-model.js';
import { MEM_SEARCH_TOOL_NAME } from '../session-host/mem-search-compaction.js';

/** The token estimator of the pass. */
export type TokenFn = (text: string) => number;

/** True when the message is the result of a `mem_search` call. */
export function isMemResult(msg: Message, map: ReadonlyMap<string, string>): boolean {
  if ((msg as { role?: string }).role !== 'toolResult') return false;
  return toolNameOf(msg, map) === MEM_SEARCH_TOOL_NAME;
}

/** The indices of the mem results (the order of the transcript). */
export function memIndices(messages: ReadonlyArray<Message>, map: ReadonlyMap<string, string>): number[] {
  const indices: number[] = [];
  messages.forEach((m, i) => { if (isMemResult(m, map)) indices.push(i); });
  return indices;
}

/** The tokens of the messages at the given indices. */
export function tokensAt(messages: ReadonlyArray<Message>, indices: readonly number[], tokenFn: TokenFn): number {
  let total = 0;
  for (const i of indices) total += tokenFn(flattenContent((messages[i] as { content?: unknown }).content));
  return total;
}

/** The tokens of everything that is NOT a mem result. */
export function chatTokensOf(
  messages: ReadonlyArray<Message>, memIdx: readonly number[], tokenFn: TokenFn,
): number {
  const mem = new Set(memIdx);
  let total = 0;
  messages.forEach((m, i) => {
    if (mem.has(i)) return;
    total += tokenFn(flattenContent((m as { content?: unknown }).content));
  });
  return total;
}

/** The message with its text replaced. */
export function replaceText(msg: Message, text: string): Message {
  const orig = (msg as { content?: unknown }).content;
  const content = typeof orig === 'string' ? text : [{ type: 'text', text }];
  return { ...msg, content } as Message;
}

/** The text that fits the token share (the head is the best match — keep it). */
export function fitTextToTokens(text: string, maxTokens: number, tokenFn: TokenFn): string {
  if (tokenFn(text) <= maxTokens) return text;
  const ratio = text.length / Math.max(1, tokenFn(text));
  let cut = Math.max(0, Math.floor(maxTokens * ratio));
  let candidate = text.slice(0, cut);
  while (candidate.length > 0 && tokenFn(candidate) > maxTokens) {
    cut = Math.floor(cut * 0.9);
    candidate = text.slice(0, cut);
  }
  return candidate;
}
