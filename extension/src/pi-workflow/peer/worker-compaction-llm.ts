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
import { digestCapChars } from './worker-compaction-fold-budget.js';
import { foldThinking } from './worker-compaction-rolling-fold.js';
import {
  SUMMARY_CONTEXT_HEADER, SUMMARY_DECISIONS_HEADER,
  parseCompactionSummary, type CompactionSummary,
} from './models/compaction-summary.js';

/** The minimal LLM surface (structurally matches `mcp/llm-provider`). */
export interface CompactionLlm {
  chat(
    messages: Array<{ role: string; content: string }>,
    options?: { maxTokens?: number; signal?: AbortSignal; disableThinking?: boolean }
  ): Promise<string>;
}

/** The output budget of the digest (the VISIBLE answer — the reasoning is extra). */
export const MAX_DIGEST_OUTPUT_TOKENS = 600;
/**
 * The timeout of the digest call (the worker waits for its synthesis turn).
 *
 * SA4E-445 Vòng 6.2 (HM4): it grew from 20.000 to 35.000 ms — the FIFO
 * queue of the compaction serializes the side-calls, so the model may be
 * BUSY when the digest arrives; the timeout must cover the QUEUE + the
 * generation, otherwise a healthy digest is killed by the contention of the
 * other workers. The signal is created INSIDE the call (the clock starts when
 * the call REALLY starts — the waiting time is NOT billed to the timeout).
 */
export const DIGEST_TIMEOUT_MS = 35_000;
/**
 * The cap of the thinking buffer sent to the LLM (the prompt stays small).
 *
 * SA4E-445 Vòng 6.2 (HM2): it is the FINAL cap of the digest prompt — the
 * rolling fold compresses the WHOLE history BEFORE it (the old
 * `slice(-12_000)` cut ~55% of the accumulated thinking away).
 *
 * SA4E-445 Vòng 6.2 (TA fix F2): the cap is DERIVED from the budget of the
 * REAL context window (`digestCapChars`) — the default window (16.384 tokens)
 * ⇒ 34.083 chars. It stays EXPORTED (the historical contract of the suite
 * `sa4e-445-uat-cc4-cc6.test.ts`).
 */
export const MAX_DIGEST_INPUT_CHARS = digestCapChars();

/** The reporter of the rolling-fold outcome (the passes + the failure). */
export type FoldReporter = (passes: number, failed?: boolean) => void;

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
  /**
   * SA4E-445 Vòng 6.2 (HM2): the OLDER thinking blocks of the session (the
   * Temp-KB entries). The rolling fold compresses them instead of dropping
   * them — the digest must see the WHOLE run, not its last 12.000 chars.
   */
  thinkingBlocks?: readonly string[];
  /**
   * SA4E-445 Vòng 6.2 (HM2): the REAL context window of the worker (the
   * overflow-safe budget of the fold is derived from it).
   */
  nCtx?: number;
}

/** The rule of the DECISIONS section (the grounded citations only). */
const DECISIONS_RULE = '- one conclusion per line: what the agent decided, found or concluded (cite file:line when the reasoning names one; ONLY include file:line that exists in the verified reads list, or lines starting with "DECISION:"; ALL OTHER hypotheses go to "Open questions — NOT verified")';

/** The rules of the IMPORTANT CONTEXT section + the global format rules. */
const CONTEXT_RULES = [
  '- one fact per line: a fact, a constraint or a risk the next turn must not lose',
  'Rules: no preamble, no closing remarks, no code blocks, one line per item, at most 8 lines per section.',
];

/**
 * The prompt that asks the model for the TWO digest sections.
 *
 * SA4E-445 Vòng 6.2 (HM2): `input.thinking` carries the FOLDED text (the
 * rolling fold compressed the whole history) — the cap below stays the FINAL
 * safety net of the prompt.
 *
 * SA4E-445 Vòng 6.2 (TA fix F2): the cap is DERIVED from the REAL window of
 * the worker (`digestCapChars(input.nCtx)`); the default window keeps the
 * historical `MAX_DIGEST_INPUT_CHARS`. The slice is a NO-OP on the fast path
 * (the folded text always fits the cap ⇒ nothing is ever lost).
 */
export function buildDigestPrompt(input: DigestInput): string {
  const cap = input.nCtx ? digestCapChars(input.nCtx) : MAX_DIGEST_INPUT_CHARS;
  const thinking = (input.thinking ?? '').slice(-cap);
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
    'Reply with EXACTLY two sections and nothing else:',
    SUMMARY_DECISIONS_HEADER,
    DECISIONS_RULE,
    SUMMARY_CONTEXT_HEADER,
    ...CONTEXT_RULES,
  ].join('\n');
}

/** The raw answer of the digest call (undefined when the call failed). */
async function digestCall(llm: CompactionLlm, input: DigestInput): Promise<string | undefined> {
  try {
    return await llm.chat([{ role: 'user', content: buildDigestPrompt(input) }], {
      // SA4E-445 PHẦN 11 (EE6) — THE REASONING HEADROOM:
      //   `max_tokens` covers the HIDDEN reasoning of a thinking model
      //   (qwen-text) AND the visible answer. With 600 tokens the model
      //   spent the whole budget on `<think>` and returned an EMPTY reply
      //   ⇒ every trip fell back to the heuristic. The repo already owns the
      //   helper (`llm-output-budget.ts` — the decider hit the same wall).
      maxTokens: withReasoningHeadroom(MAX_DIGEST_OUTPUT_TOKENS),
      signal: AbortSignal.timeout(DIGEST_TIMEOUT_MS),
      // SA4E-445 Vòng 6.2 (HM0): the local reasoning model must NOT burn the
      // digest budget on `<think>` (it answered with an EMPTY body ⇒ every
      // trip fell back to the heuristic — RUN-LOG #43/#44).
      disableThinking: true,
    });
  } catch (err) {
    logger.warn('[WorkerCompaction] the LLM digest failed — falling back to the heuristic', { error: String(err) });
    return undefined;
  }
}

/**
 * Ask the LLM for the digest (fail-open → `undefined`).
 *
 * `undefined` means "the LLM could not answer" — the caller then uses the
 * deterministic heuristic. A digest with zero lines is also `undefined`: an
 * empty summary would hide the worker's reasoning without adding anything.
 *
 * SA4E-445 Vòng 6.2 (HM2): the thinking is FOLDED first (the rolling fold
 * compresses the WHOLE history — the old `slice(-12_000)` cut ~55% of it
 * away). A fold that does not really compress is REJECTED ⇒ the digest
 * falls back to the deterministic heuristic (the same fail-open contract).
 *
 * SA4E-445 Vòng 6.2 (bổ sung): `onFold` reports the number of fold passes
 * (0 = the fast path) AND the failure of the fold (the ratio guard rejected
 * it) so the caller can COUNT them — the passes were lost inside this
 * function and the live run could not measure them. The parameter is
 * OPTIONAL: every old call site (2 args) runs exactly as before.
 */
export async function summarizeWithLlm(
  llm: CompactionLlm | undefined, input: DigestInput, onFold?: FoldReporter,
): Promise<CompactionSummary | undefined> {
  if (!llm) return undefined;
  const fold = await foldThinking({
    llm, thinkingBlocks: input.thinkingBlocks, thinking: input.thinking,
    files: input.files, nCtx: input.nCtx,
  });
  onFold?.(fold.passes, fold.failed);
  if (fold.failed) return undefined;
  const thinking = fold.text ?? input.thinking ?? '';
  if (!thinking.trim()) return undefined;
  const raw = await digestCall(llm, { ...input, thinking });
  if (raw === undefined) return undefined;
  const parsed = parseCompactionSummary(raw);
  if (!parsed.decisions.length && !parsed.context.length) return undefined;
  return { ...parsed, source: 'llm' };
}
