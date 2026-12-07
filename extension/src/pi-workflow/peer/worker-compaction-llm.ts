/**
 * SA4E-445 PHẦN 9 (CC4) — the LLM-BASED compaction of ONE worker context.
 *
 * RUN-LOG #43/#44 (2026-11-21) — the user's requirement: the compaction is
 * LLM-based, structured, and fails open to a heuristic.
 *
 * WHY A SIDE-CALL IS SAFE AT THE BRAKE POINT:
 *   The brake (`session.abort()`) stops only the IN-FLIGHT generation of the
 *   worker session — it does not destroy the session and it does not block a
 *   NEW model call. The digest is an OUTPUT: it replaces the content that is
 *   about to be evicted, so the side-call is net-negative on tokens.
 *
 * WHY THE DIGEST MUST BE BUILT HERE AND NOT AFTER THE SYNTHESIS TURN:
 *   The worker's own structured conclusions (`FINDING:` / `DECISION:` lines)
 *   only exist AFTER the synthesis turn — the digest injected INTO that turn
 *   cannot contain them (chicken-and-egg). What exists at the brake point is
 *   the THINKING buffer, and the thinking buffer is exactly what the eviction
 *   destroys. So the digest is the summary of the thinking, computed while the
 *   thinking is still intact.
 *
 * FAIL-OPEN (the same pattern as `SessionCompactor.buildSummary`):
 *   no LLM / timeout / error / empty reply → the caller falls back to the
 *   deterministic heuristic. The compaction NEVER fails because of the digest.
 */
import { logger } from '../../logger.js';
import { withReasoningHeadroom } from './llm-output-budget.js';
import {
  SUMMARY_CONTEXT_HEADER, SUMMARY_DECISIONS_HEADER,
  parseCompactionSummary, type CompactionSummary,
} from './models/compaction-summary.js';

/** The minimal LLM surface (structurally matches `mcp/llm-provider`). */
export interface CompactionLlm {
  chat(
    messages: Array<{ role: string; content: string }>,
    options?: { maxTokens?: number; signal?: AbortSignal }
  ): Promise<string>;
}

/** The output budget of the digest (the VISIBLE answer — the reasoning is extra). */
export const MAX_DIGEST_OUTPUT_TOKENS = 600;
/** The timeout of the digest call (the worker waits for its synthesis turn). */
export const DIGEST_TIMEOUT_MS = 20_000;
/** The cap of the thinking buffer sent to the LLM (the prompt stays small). */
export const MAX_DIGEST_INPUT_CHARS = 12_000;

/** The input of the digest call. */
export interface DigestInput {
  /** The accumulated thinking of the worker (what is about to be evicted). */
  thinking?: string;
  /** The task of the worker (so the digest keeps the objective). */
  task?: string;
  /** The files the worker really read. */
  files?: readonly string[];
  /** The number of tool calls the worker made. */
  toolCalls?: number;
}

/** The prompt that asks the model for the TWO digest sections. */
export function buildDigestPrompt(input: DigestInput): string {
  const thinking = (input.thinking ?? '').slice(-MAX_DIGEST_INPUT_CHARS);
  const files = (input.files ?? []).slice(0, 12).join(', ') || '(none)';
  return [
    'You are compacting the working memory of a code-review agent that is about to run out of context.',
    'Everything below is the agent\'s own reasoning. Extract what must NOT be lost.',
    '',
    `TASK: ${(input.task ?? '(unknown)').slice(0, 400)}`,
    `FILES READ: ${files}`,
    `TOOL CALLS: ${input.toolCalls ?? 0}`,
    '',
    'REASONING:',
    thinking || '(no reasoning captured)',
    '',
    `Reply with EXACTLY two sections and nothing else:`,
    `${SUMMARY_DECISIONS_HEADER}`,
    '- one conclusion per line: what the agent decided, found or concluded (cite file:line when the reasoning names one; ONLY include file:line that exists in the verified reads list, or lines starting with "DECISION:"; ALL OTHER hypotheses go to "Open questions — NOT verified")',
    `${SUMMARY_CONTEXT_HEADER}`,
    '- one fact per line: a fact, a constraint or a risk the next turn must not lose',
    'Rules: no preamble, no closing remarks, no code blocks, one line per item, at most 8 lines per section.',
  ].join('\n');
}

/**
 * Ask the LLM for the digest (fail-open → `undefined`).
 *
 * `undefined` means "the LLM could not answer" — the caller then uses the
 * deterministic heuristic. A digest with zero lines is also `undefined`: an
 * empty summary would hide the worker's reasoning without adding anything.
 */
export async function summarizeWithLlm(
  llm: CompactionLlm | undefined, input: DigestInput,
): Promise<CompactionSummary | undefined> {
  if (!llm) return undefined;
  if (!input.thinking || input.thinking.trim().length === 0) return undefined;
  try {
    const raw = await llm.chat([{ role: 'user', content: buildDigestPrompt(input) }], {
      // SA4E-445 PHẦN 11 (EE6) — THE REASONING HEADROOM:
      //   `max_tokens` covers the HIDDEN reasoning of a thinking model
      //   (qwen-text) AND the visible answer. With 600 tokens the model
      //   spent the whole budget on `<think>` and returned an EMPTY reply
      //   ⇒ every trip fell back to the heuristic. The repo already owns the
      //   helper (`llm-output-budget.ts` — the decider hit the same wall).
      maxTokens: withReasoningHeadroom(MAX_DIGEST_OUTPUT_TOKENS),
      signal: AbortSignal.timeout(DIGEST_TIMEOUT_MS),
    });
    const parsed = parseCompactionSummary(raw ?? '');
    if (!parsed.decisions.length && !parsed.context.length) return undefined;
    return { ...parsed, source: 'llm' };
  } catch (err) {
    logger.warn('[WorkerCompaction] the LLM digest failed — falling back to the heuristic', { error: String(err) });
    return undefined;
  }
}
