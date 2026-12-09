/**
 * SA4E-445 Vòng 6.2 (HM2) — the ROLLING FOLD of the accumulated thinking.
 *
 * THE DEFECT IT FIXES (measured on the live Temp-KB of the UAT window):
 *   the digest prompt took `slice(-12_000)` of the accumulated thinking
 *   (`worker-compaction-llm.ts`) ⇒ the worker `c103c407` (5 blocks / 18.352
 *   chars) LOST ~55% of its reasoning and the earlier turns of `ad301934`
 *   (3 blocks / 13.050 chars) were lost COMPLETELY. The digest is the ONLY
 *   content that survives the eviction ⇒ the cut destroys the conclusions.
 *
 * THE FIX: the WHOLE history is COMPRESSED through the LLM (in chunks that
 * always fit the context window) instead of being cut. The OLDEST block is
 * folded first and the running summary carries it forward ⇒ the digest sees
 * the whole run, not its last 12.000 chars.
 *
 * THE RULES:
 *   - READ-ONLY: the fold only READS the Temp-KB entries (`getEntries`); it
 *     never offloads, clears or writes anything;
 *   - the FAST PATH: a thinking that already fits the chunk budget of the REAL
 *     window needs NO fold ⇒ the compaction makes exactly ONE LLM command (the
 *     digest); the budget is measured in TOKENS, never in chars (TA fix F2);
 *   - the OUTPUT NEVER exceeds the digest cap and the summary (the compressed
 *     old history) ALWAYS survives it (TA fix F1);
 *   - the OVERFLOW-SAFE BUDGET: the chunk size is derived from the REAL
 *     context window (`nCtx`), never from a hard-coded guess;
 *   - the RATIO GUARD: a "compaction" that does not really compress is
 *     REJECTED (the digest falls back to the deterministic heuristic) — a
 *     fold that makes the text BIGGER is worse than no fold at all;
 *   - the ANTI-HALLUCINATION: a citation of a file the worker did NOT read
 *     is demoted to "Open questions — NOT verified", never kept as a fact;
 *   - the LATENCY BUDGET: the fold stops at `COMPACT_LATENCY_BUDGET_MS` and
 *     the caller counts every call (`compactionLlmCalls` / `totalCompactionMs`).
 *
 * (The BUDGET lives in worker-compaction-fold-budget.ts and the TEXT helpers
 * in worker-compaction-fold-text.ts — one concern per file.)
 */
import { withReasoningHeadroom } from './llm-output-budget.js';
import {
  compactBudget, digestCapChars, estimateTokens, splitAtLastCompleteSentence,
} from './worker-compaction-fold-budget.js';
import { assembleFold, fitsFastPath } from './worker-compaction-fold-assemble.js';
import { buildFoldPrompt, dedupeBlocks, enforceGrounding } from './worker-compaction-fold-text.js';
import {
  effectiveChunkChars, fitsInOnePass, type FoldStopState,
} from './worker-compaction-fold-stop.js';
import type { CompactionLlm } from './worker-compaction-llm.js';

/** The latency budget of the compaction of ONE worker (ms). */
export const COMPACT_LATENCY_BUDGET_MS = 10_000;
/** The timeout of ONE fold call (ms). */
export const COMPACT_FOLD_TIMEOUT_MS = 5_000;
/** The output budget of ONE fold call (tokens). */
export const COMPACT_FOLD_OUTPUT_TOKENS = 800;
/** The share of the chunk the folded output must stay BELOW (the ratio guard). */
export const COMPACT_MAX_OUTPUT_RATIO = 0.75;

/** The input of the rolling fold. */
export interface CompactFoldInput {
  /** The fail-open LLM of the worker session (undefined → the fold fails). */
  llm?: CompactionLlm;
  /** The OLDER thinking blocks of the session (the Temp-KB entries). */
  thinkingBlocks?: readonly string[];
  /** The thinking of the current turn (the newest block). */
  thinking?: string;
  /** The files the worker really read (the anti-hallucination allowlist). */
  files?: readonly string[];
  /** The REAL context window of the worker (tokens). */
  nCtx?: number;
}

/** The result of ONE rolling fold. */
export interface CompactFoldResult {
  /** The folded text (the original when no fold was needed). */
  text: string;
  /** The number of fold passes (0 = the fast path). */
  passes: number;
  /** True when the fold failed (empty reply or the ratio guard tripped). */
  failed: boolean;
}

/** The accumulator of ONE rolling fold (the limits included). */
interface FoldState extends FoldStopState {
  /** The number of passes already paid for. */
  passes: number;
  /** The hard cap of the passes (the latency + the size budget). */
  maxPasses: number;
  /** The deadline of the fold (ms since the epoch). */
  deadline: number;
}

/** The accumulator of a fold over a text (the limits are derived here). */
function foldStateOf(text: string, nCtx?: number): FoldState {
  const budget = compactBudget(nCtx);
  return {
    summary: '', pending: text, passes: 0,
    maxPasses: Math.max(4, Math.ceil(estimateTokens(text) / budget.chunkTokenLimit) + 2),
    chunkTokenLimit: budget.chunkTokenLimit,
    chunkCharLimit: budget.chunkCharLimit,
    cap: digestCapChars(nCtx),
    deadline: Date.now() + COMPACT_LATENCY_BUDGET_MS,
  };
}

/** Ask the LLM to fold ONE chunk (fail-open → undefined). */
async function foldCall(
  llm: CompactionLlm | undefined, summary: string | undefined, chunk: string, files: readonly string[],
): Promise<string | undefined> {
  if (!llm) return undefined;
  try {
    const raw = await llm.chat([{ role: 'user', content: buildFoldPrompt(summary, chunk, files) }], {
      maxTokens: withReasoningHeadroom(COMPACT_FOLD_OUTPUT_TOKENS),
      signal: AbortSignal.timeout(COMPACT_FOLD_TIMEOUT_MS),
      // SA4E-445 Vòng 6.2 (HM0): the local reasoning model must NOT burn the
      // fold budget on `<think>` (it answered with an EMPTY body ⇒ a cut).
      disableThinking: true,
    });
    const text = (raw ?? '').trim();
    return text.length > 0 ? text : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Fold ONE chunk into the running summary.
 *
 * @returns The new summary, or `undefined` when the fold must be REJECTED
 *          (the model answered nothing, or the "compaction" did not compress).
 */
async function foldPass(
  llm: CompactionLlm | undefined, state: FoldState, chunk: string, files: readonly string[],
): Promise<string | undefined> {
  const reply = await foldCall(llm, state.summary, chunk, files);
  if (!reply) return undefined;
  const compacted = enforceGrounding(reply, files);
  // SA4E-445 Vòng 6.2 (HM2): the denominator is the WHOLE input of the call
  // (the running summary + the chunk) — the summary is PART of the prompt ⇒
  // comparing the reply with the chunk alone rejected a valid compression.
  const inputTokens = estimateTokens(state.summary) + estimateTokens(chunk);
  if (estimateTokens(compacted) >= inputTokens * COMPACT_MAX_OUTPUT_RATIO) return undefined;
  return compacted;
}

/**
 * Run the fold passes (the deadline + the ratio guard decide the outcome).
 *
 * @returns `{ failed: true }` when a pass was REJECTED (the heuristic takes
 *          over — the caller keeps the ORIGINAL text).
 */
async function runFoldPasses(state: FoldState, input: CompactFoldInput): Promise<{ failed: boolean }> {
  while (state.passes < state.maxPasses && Date.now() < state.deadline) {
    // SA4E-445 Vòng 6.2 (HM2): the summary + the pending already fit ONE
    // chunk ⇒ the assembly merges them (one LLM call is saved).
    if (fitsInOnePass(state)) break;
    if (!state.pending) {
      if (state.summary.length <= state.cap) break;
      state.pending = state.summary; state.summary = '';
      continue;
    }
    const { head, tail } = splitAtLastCompleteSentence(state.pending, effectiveChunkChars(state));
    if (!head) break;
    const compacted = await foldPass(input.llm, state, head, input.files ?? []);
    if (compacted === undefined) return { failed: true };
    state.summary = compacted; state.pending = tail; state.passes += 1;
  }
  return { failed: false };
}

/**
 * Fold the accumulated thinking into a shorter form (the ROLLING fold).
 *
 * The FAST PATH (0 passes) is taken when the whole thinking already fits the
 * chunk budget of the REAL window ⇒ the compaction pays for exactly ONE LLM
 * command (the digest).
 */
export async function foldThinking(input: CompactFoldInput): Promise<CompactFoldResult> {
  const blocks = dedupeBlocks([...(input.thinkingBlocks ?? []), input.thinking ?? '']);
  if (!blocks.length) return { text: '', passes: 0, failed: false };
  const text = blocks.join('\n\n');
  if (fitsFastPath(text, input.nCtx)) return { text, passes: 0, failed: false };
  const state = foldStateOf(text, input.nCtx);
  const outcome = await runFoldPasses(state, input);
  if (outcome.failed) return { text, passes: state.passes, failed: true };
  return { text: assembleFold(state.pending, state.summary, state.cap), passes: state.passes, failed: false };
}
