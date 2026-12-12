/**
 * SA4E-445 Vòng 2.5 — the fixtures of the `mem_search` compaction replay.
 *
 * THE MEASUREMENT (UAT r2): ONE `mem_search` returned 61.050 chars (15.263
 * tokens) — the payload that killed the 16K worker before it reported.
 *
 * The fixtures are hermetic (the temp folder of the OS) — the assertions
 * NEVER depend on the real files of the repository (it changes over time).
 */
import type { Message } from '@earendil-works/pi-ai';
import { flattenContent } from '../transcript-compaction/messages.js';

/** The token estimator of the measurement (chars/4 — the UAT heuristic). */
export const chars4 = (text: string): number => Math.ceil(text.length / 4);

/** A realistic `mem_search` result (the real format of the backend dispatcher). */
export function memResultText(entries: number, totalChars: number): string {
  const parts: string[] = [`Found ${entries} results:\n`];
  const perEntry = Math.max(200, Math.floor(totalChars / (entries + 1)));
  for (let i = 0; i < entries; i++) {
    parts.push(`[REQUIREMENT] The business rule ${i} of the reviewed ticket`);
    parts.push(`  ID: ${653347 + i} | Tier: project | Scope: PROJECT | Source: documents/SA4E-445/BRD.md | Score: 0.${900 - i}`);
    parts.push(`  Content: ${'x'.repeat(perEntry)}`);
    parts.push('');
  }
  const text = parts.join('\n');
  const pad = totalChars - text.length;
  return pad > 0 ? `${text}[PAD] ${'y'.repeat(pad)}\n` : text;
}

/** The chat part of the transcript (the tokens that are NOT a mem result). */
export function chatMessage(tokens: number): Message {
  return { role: 'user', content: 'c'.repeat(tokens * 4), timestamp: 0 } as Message;
}

/** The `mem_search` result of the transcript. */
export function memMessage(tokens: number): Message {
  const text = memResultText(8, tokens * 4);
  return {
    role: 'toolResult', toolCallId: 'tc-mem', toolName: 'mem_search',
    content: [{ type: 'text', text }], timestamp: 0,
  } as Message;
}

/** The total tokens of the transcript (chat + mem). */
export function totalTokens(messages: ReadonlyArray<Message>): number {
  return messages.reduce((sum, m) => sum + chars4(flattenContent((m as { content?: unknown }).content)), 0);
}
