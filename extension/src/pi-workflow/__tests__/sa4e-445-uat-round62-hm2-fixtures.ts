/**
 * SA4E-445 Vòng 6.2 (HM2) — the SHARED fixtures of the rolling-fold suites.
 *
 * (One concern per file: the helpers live here so BOTH suites use the SAME
 * recorder — no duplicated helper, no divergent expectation.)
 */
import { vi } from 'vitest';
import type { CompactionLlm } from '../peer/worker-compaction-llm.js';

/** ONE recorded call of the LLM. */
export interface LlmCall { prompt: string; disableThinking?: boolean }

/** The reply of the digest call (the two sections the prompt asks for). */
export const DIGEST_REPLY = 'DECISIONS:\n- the worker found a null deref\nIMPORTANT CONTEXT:\n- src/a.ts is the entry point';

/** A recorded LLM (the fold + the digest are told apart by their prompt). */
export function recordingLlm(reply: (prompt: string, index: number) => string) {
  const calls: LlmCall[] = [];
  const llm: CompactionLlm = {
    chat: vi.fn(async (messages, options) => {
      const prompt = messages[0]?.content ?? '';
      calls.push({ prompt, disableThinking: options?.disableThinking });
      return reply(prompt, calls.length - 1);
    }),
  };
  return { llm, calls };
}

/** The chunk the fold sent (the text between the two markers of the prompt). */
export function chunkOf(prompt: string): string {
  const at = prompt.indexOf('NEW CHUNK:');
  if (at < 0) return '';
  return prompt.slice(at + 'NEW CHUNK:'.length).split('\n\nOutput rules:')[0] ?? '';
}

/** The running summary the fold sent (the text between the two markers). */
export function summaryOf(prompt: string): string {
  const at = prompt.indexOf('RUNNING SUMMARY:');
  if (at < 0) return '';
  return prompt.slice(at + 'RUNNING SUMMARY:'.length).split('\n\nNEW CHUNK:')[0] ?? '';
}

/** A thinking of `size` chars that also holds a conclusion (the heuristic). */
export function thinkingOf(size: number): string {
  const sentence = 'src/a.ts:12 has a null dereference bug on boot, the guard is missing. ';
  return sentence.repeat(Math.ceil(size / sentence.length)).slice(0, size);
}

/** True when the prompt is the FOLD prompt (the digest prompt is the other). */
export function isFoldPrompt(prompt: string): boolean {
  return prompt.includes('folding the working memory');
}

/** True when the prompt is the DIGEST prompt. */
export function isDigestPrompt(prompt: string): boolean {
  return prompt.includes('compacting the working memory');
}
