/**
 * SA4E-445 vá 4 — the CHAT tokens of the live transcript.
 *
 * The `mem_search` compaction is DYNAMIC: the payload gives way ONLY when the
 * chat + the payload cross the safe threshold of the tier. The chat tokens
 * are therefore measured from the LIVE transcript (the `context` event of the
 * session) — the chat is everything that is NOT a `mem_search` result.
 *
 * WHY A SEPARATE MODULE: the tool-feedback extension (the patch that reaches
 * the transcript) and the session-eviction apply (the budget of the
 * transcript) must agree on what "the chat" means — one measurement, one
 * place (the repo standard: one concern per file).
 */
import type { Message } from '@earendil-works/pi-ai';
import { flattenContent } from '../transcript-compaction/messages.js';
import { buildToolNameMap, toolNameOf } from '../transcript-compaction/evidence-compactor-model.js';
import { MEM_SEARCH_TOOL_NAME } from './mem-search-compaction.js';
import { textTokens } from './mem-search-budget.js';

/** True when the message is the result of a `mem_search` call. */
function isMemResult(msg: Message, map: ReadonlyMap<string, string>): boolean {
  if ((msg as { role?: string }).role !== 'toolResult') return false;
  return toolNameOf(msg, map) === MEM_SEARCH_TOOL_NAME;
}

/**
 * The tokens of the chat part of a transcript (everything that is NOT a mem
 * payload). The mem payloads are measured separately (they are the part that
 * gives way).
 */
export function chatTokensOfMessages(messages: ReadonlyArray<unknown>): number {
  const list = messages as ReadonlyArray<Message>;
  const map = buildToolNameMap(list);
  let total = 0;
  for (const msg of list) {
    if (isMemResult(msg, map)) continue;
    total += textTokens(flattenContent((msg as { content?: unknown }).content));
  }
  return total;
}

/**
 * The tokens of the WHOLE transcript (the chat + the mem payloads).
 *
 * SA4E-445 vá 4 (P1) — the OVERFLOW HEADROOM: the chat-only measure ignored
 * the mem payloads that are ALREADY in the transcript (a payload that fits the
 * budget stays 100% ⇒ the context really holds it). Two `mem_search` calls in
 * ONE turn therefore measured the SAME chat ⇒ the second payload was kept raw
 * too ⇒ the context grew past the tier (8.500 tokens on a 5.500-token tier)
 * and the turn died with `TOKEN_HEADROOM_REACHED` before the transcript
 * compaction could run.
 *
 * The threshold must therefore be measured against the WHOLE transcript.
 */
export function transcriptTokensOfMessages(messages: ReadonlyArray<unknown>): number {
  const list = messages as ReadonlyArray<Message>;
  const map = buildToolNameMap(list);
  let mem = 0;
  for (const msg of list) {
    if (!isMemResult(msg, map)) continue;
    mem += textTokens(flattenContent((msg as { content?: unknown }).content));
  }
  return chatTokensOfMessages(messages) + mem;
}
