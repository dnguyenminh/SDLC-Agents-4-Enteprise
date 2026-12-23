/**
 * SA4E-445 — the TYPES of the LLM digest of ONE worker context.
 *
 * (Split out of `worker-compaction-llm.ts` — the types, the prompt and the
 * call are three concerns; the repo standard keeps every file inside 200
 * lines.)
 *
 * The types stay re-exported from `worker-compaction-llm.ts` ⇒ every old
 * import path keeps working.
 */

/** The minimal LLM surface (structurally matches `mcp/llm-provider`). */
export interface CompactionLlm {
  chat(
    messages: Array<{ role: string; content: string }>,
    options?: { maxTokens?: number; signal?: AbortSignal; disableThinking?: boolean }
  ): Promise<string>;
}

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
  /**
   * SA4E-445 Vòng 6.2.2 (HM6): the failed tool calls of the ledger.
   *
   * They are facts the next turn must not lose ⇒ the digest prompt carries
   * them and the `Important Context` section of the block shows them.
   */
  toolErrors?: readonly string[];
  /**
   * SA4E-445 Vòng 6.2.2 (HM6): the reads that found NOTHING (the evidence
   * gaps) — the model must know what the worker could not read.
   */
  evidenceGaps?: readonly string[];
  /**
   * SA4E-445 fix #8: hard constraints from agent persona digest (CANNOT do, MUST, NEVER).
   * Injected from the agent persona digest (SHA-256 cached) for the worker's role.
   */
  roleBoundaries?: readonly string[];
}
