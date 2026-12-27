/**
 * SA4E-445 PHẦN 9 (CC4) — the MODEL of the compaction digest.
 *
 * RUN-LOG #43 (2026-11-21) — the user's requirement:
 *   "compaction must be LLM-based with structured sections
 *    (Objective/Requirements/Decisions/Work State/Next Move/
 *     Relevant Files/Important Context) and fail-open to heuristic."
 *
 * RUN-LOG #44 — "the compaction must call the LLM".
 *
 * THE DEFECT THIS FILE FIXES (UAT 2026-11-30, tab `4072cc67`):
 *   `worker-context-compaction-block.ts` took the `Decisions` section from
 *   `input.thinking?.trim().slice(0, 200)` — the FIRST 200 chars of the
 *   accumulated thinking buffer, i.e. the OPENING PREAMBLE
 *   ("Let me start by exploring my scope…"). The analysis itself (9.358
 *   chars) sat in the MIDDLE of the buffer and was thrown away. The block
 *   even cut a line IN HALF (it ended with `- e`).
 *
 * THE DIGEST:
 *   The digest is the ONLY content that survives the eviction, so it must
 *   carry the worker's CONCLUSIONS — not its opening sentence. The digest
 *   is produced by the LLM (the primary source) and falls back to a
 *   deterministic heuristic (fail-open) when no LLM is reachable.
 *
 * THE TWO SOURCES ARE NOT INTERCHANGEABLE:
 *   - the LLM reads the thinking buffer WHILE the context is still intact
 *     (the brake point), so it can summarise what is about to be evicted;
 *   - the heuristic reads the same buffer without a model, so it can only
 *     pick the sentences that LOOK like conclusions.
 *
 * The source is recorded in the digest so a reader always knows whether the
 * `Decisions` section was model-written or heuristic-selected.
 *
 * SA4E-445 Vòng 6.2.2 (HM6): the digest carries the SEVEN sections of the
 * frame (`sections`) beside the two flat legacy fields (`decisions` /
 * `context`) — the flat fields stay so the old fixtures and the old
 * consumers keep working.
 */
import { emptySections, type CompactionSections } from './compaction-sections.js';

export { emptySections, type CompactionSections } from './compaction-sections.js';

/** Where the digest came from (the reader must know). */
export type CompactionSummarySource = 'llm' | 'heuristic' | 'none';

/** The structured digest of ONE worker context. */
export interface CompactionSummary {
  /** The worker's conclusions (what it decided / what it found). */
  decisions: string[];
  /** The facts the next turn must not lose. */
  context: string[];
  /** Where the digest came from. */
  source: CompactionSummarySource;
  /**
   * SA4E-445 Vòng 6.2.2 (HM6): the seven sections of the frame.
   *
   * OPTIONAL on purpose: the old fixtures (and the old callers) carry only
   * the two flat fields — `sectionsOf` fills the gaps.
   */
  sections?: CompactionSections;
}

/** The prefix of the DECISIONS section of the LLM reply. */
export const SUMMARY_DECISIONS_HEADER = 'DECISIONS:';
/** The prefix of the IMPORTANT CONTEXT section of the LLM reply. */
export const SUMMARY_CONTEXT_HEADER = 'IMPORTANT CONTEXT:';

/** An empty digest (the honest "nothing to say" answer). */
export function emptySummary(source: CompactionSummarySource = 'none'): CompactionSummary {
  return { decisions: [], context: [], source, sections: emptySections() };
}

/**
 * The ELEVEN buckets of a digest — ALWAYS full.
 *
 * A consumer never has to write `summary.sections?.objective ?? []` (the
 * scattered `?.` + `?? []` is how a missing section became `undefined` in a
 * consumer). A missing section is an EMPTY array; a digest that carries no
 * `sections` at all falls back to the two flat legacy fields.
 *
 * @param summary - The digest (undefined ⇒ the empty frame).
 * @returns The eleven buckets (never `undefined`).
 */
export function sectionsOf(summary?: CompactionSummary): CompactionSections {
  const s = summary?.sections;
  return {
    objective: s?.objective ?? [],
    requirements: s?.requirements ?? [],
    decisions: s?.decisions ?? summary?.decisions ?? [],
    completed: s?.completed ?? [],
    active: s?.active ?? [],
    blocked: s?.blocked ?? [],
    nextMove: s?.nextMove ?? [],
    relevantFiles: s?.relevantFiles ?? [],
    importantContext: s?.importantContext ?? summary?.context ?? [],
    deadEnds: s?.deadEnds ?? [],
    alreadyRun: s?.alreadyRun ?? [],
    roleBoundaries: s?.roleBoundaries ?? [],
  };
}

/** True when the digest carries NOTHING (an empty answer is not a digest). */
export function isEmptySections(sections: CompactionSections): boolean {
  return Object.values(sections).every((items) => items.length === 0);
}

export { parseCompactionSummary } from './compaction-summary-parse.js';
