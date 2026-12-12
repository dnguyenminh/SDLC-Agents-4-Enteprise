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
import { buildDigestSectionPrompt } from './worker-compaction-digest-sections.js';
import {
  parseCompactionSummary, isEmptySections, type CompactionSummary,
} from './models/compaction-summary.js';
import type { CompactionLlm, DigestInput, FoldReporter } from './worker-compaction-llm-types.js';

export type { CompactionLlm, DigestInput, FoldReporter } from './worker-compaction-llm-types.js';

/**
 * The output budget of the digest (the VISIBLE answer — the reasoning is extra).
 *
 * SA4E-445 Vòng 6.2.2 (HM6 — budget fix): REVERTED from 900 back to 600.
 * The live run `preuat-qwen16k-r13` (13 trips) measured 11 digest fallbacks
 * — 10 of them aborted at exactly 45.0xx s, i.e. the 900-token budget pushed
 * the GENERATION past the timeout under the REAL contention (11 workers +
 * coordinator on one local server) ⇒ HM6 had NO measurable evidence at all.
 * The isolated measurement on the SAME server/model with the SAME production
 * prompt (8.886 prompt tokens) showed that 600 answer tokens ALREADY returns
 * ALL TEN headers of the SEVEN sections (2.743 chars) — the extra 300 tokens
 * add NO section, they only make the digest longer (2.874 chars) and slower
 * (22,7–47,8 s vs 25,8–33,6 s). ⇒ 900 was a cost without value ⇒ back to 600.
 */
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
 *
 * SA4E-445 Vòng 6.2.2 (HM6 — budget fix): 35.000 → 45.000 → 60.000 ms. The
 * isolated measurement of the SAME server/model gave a p100 of 47,8 s (the
 * outlier of the 600-token run) ⇒ 45 s is NOT enough. 60.000 ms is the
 * budget of the GENERATION — it is NOT a relaxation of any quality gate
 * (these two constants are NOT gate criteria).
 *
 * THE PRINCIPLE IS UNCHANGED: the AbortSignal is created INSIDE
 * `digestCall` ⇒ the clock starts when the call REALLY starts ⇒ the FIFO
 * waiting time is NOT billed to the timeout.
 */
export const DIGEST_TIMEOUT_MS = 60_000;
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

/**
 * The prompt that asks the model for the SEVEN sections of the digest.
 *
 * SA4E-445 Vòng 6.2 (HM2): `input.thinking` carries the FOLDED text (the
 * rolling fold compressed the whole history) — the cap below stays the FINAL
 * safety net of the prompt.
 *
 * SA4E-445 Vòng 6.2 (TA fix F2): the cap is DERIVED from the REAL window of
 * the worker (`digestCapChars(input.nCtx)`); the default window keeps the
 * historical `MAX_DIGEST_INPUT_CHARS`. The slice is a NO-OP on the fast path
 * (the folded text always fits the cap ⇒ nothing is ever lost).
 *
 * SA4E-445 Vòng 6.2.2 (HM6): the prompt now speaks the SAME language as the
 * block — the seven sections of the shared frame (plus the failed tool calls
 * and the evidence gaps of the ledger).
 */
export function buildDigestPrompt(input: DigestInput): string {
  const cap = input.nCtx ? digestCapChars(input.nCtx) : MAX_DIGEST_INPUT_CHARS;
  const thinking = (input.thinking ?? '').slice(-cap);
  return buildDigestSectionPrompt({
    thinking,
    task: input.task,
    files: input.files,
    toolCalls: input.toolCalls,
    toolErrors: input.toolErrors,
    evidenceGaps: input.evidenceGaps,
  });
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
  // SA4E-445 Vòng 6.2.2 (HM6): the digest carries SEVEN sections ⇒ the
  // emptiness check looks at the WHOLE frame (a reply that only filled
  // `Objective` + `Next Move` is a real digest, not an empty one).
  if (isEmptySections(parsed.sections)) return undefined;
  return { ...parsed, source: 'llm' };
}
