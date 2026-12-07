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
 */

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
}

/** The prefix of the DECISIONS section of the LLM reply. */
export const SUMMARY_DECISIONS_HEADER = 'DECISIONS:';
/** The prefix of the IMPORTANT CONTEXT section of the LLM reply. */
export const SUMMARY_CONTEXT_HEADER = 'IMPORTANT CONTEXT:';

/** An empty digest (the honest "nothing to say" answer). */
export function emptySummary(source: CompactionSummarySource = 'none'): CompactionSummary {
  return { decisions: [], context: [], source };
}

/** Split a reply into its bullet lines (the model may use `-`, `*` or a number). */
function bulletLines(raw: string): string[] {
  const out: string[] = [];
  for (const line of (raw ?? '').split(/\r?\n/)) {
    const t = line.trim();
    if (!t) continue;
    const m = t.match(/^(?:[-*•]|\d+[.)])\s+(.*)$/);
    if (m) { out.push(m[1].trim()); continue; }
    // A section may also hold plain sentences (one per line).
    out.push(t);
  }
  return out.filter((l) => l.length > 0);
}

/**
 * A section header of the reply (`DECISIONS:` / `IMPORTANT CONTEXT:`).
 *
 * SA4E-445 PHẦN 11 (EE9) — THE ORDER-INDEPENDENT PARSE:
 *   the old parser used `indexOf` on both headers, so a reply that put
 *   `IMPORTANT CONTEXT:` FIRST lost the `DECISIONS` body (it was swallowed
 *   by the context slice). The parser now walks the lines and switches the
 *   section on the header it meets — the order does not matter. The header
 *   may also carry markdown (`## DECISIONS`, `**DECISIONS:**`).
 *
 * SA4E-445 PHẦN 12 (FF4) — A SENTENCE IS NOT A HEADER:
 *   the colon was OPTIONAL and the trailing text was captured, so a plain
 *   sentence of the `IMPORTANT CONTEXT` section ("Decisions in src/a.ts:10
 *   are not persisted.") matched the header, jumped BACK to the `decisions`
 *   section and truncated the sentence ("in src/a.ts:10 are not persisted.").
 *   A header now either ends the line or carries its text after a colon.
 */
const SECTION_HEADER_RE = /^\s*(?:#{1,4}\s*)?(?:\*\*)?\s*(DECISIONS|IMPORTANT CONTEXT)\s*(?::\s*(?:\*\*)?\s*(.*)|(?:\*\*)?\s*)$/i;

/** The two buckets the parser fills (the sections of the digest). */
interface SummaryBuckets {
  decisions: string[];
  context: string[];
  preamble: string[];
  section: 'decisions' | 'context' | undefined;
}

/** The bucket a line belongs to (the section it was written under). */
function bucketOf(state: SummaryBuckets): string[] {
  if (state.section === 'decisions') return state.decisions;
  if (state.section === 'context') return state.context;
  return state.preamble;
}

/**
 * Parse the LLM reply into the two digest sections.
 *
 * The reply format is FIXED (the prompt asks for it):
 *
 *     DECISIONS:
 *     - <one conclusion per line>
 *     IMPORTANT CONTEXT:
 *     - <one fact per line>
 *
 * A reply without the headers is still parsed (the whole reply becomes the
 * decisions) — a slightly-off format must not lose the content.
 */
export function parseCompactionSummary(raw: string): { decisions: string[]; context: string[] } {
  const text = (raw ?? '').trim();
  if (!text) return { decisions: [], context: [] };
  const state: SummaryBuckets = { decisions: [], context: [], preamble: [], section: undefined };
  for (const line of text.split(/\r?\n/)) {
    const header = line.match(SECTION_HEADER_RE);
    if (header) {
      state.section = header[1]!.toUpperCase() === 'DECISIONS' ? 'decisions' : 'context';
      if (header[2]?.trim()) bucketOf(state).push(header[2].trim());
      continue;
    }
    const t = line.trim();
    if (t) bucketOf(state).push(...bulletLines(t));
  }
  // No header at all — the whole reply is the decisions (the old behaviour).
  if (!state.section) return { decisions: state.preamble, context: [] };
  return { decisions: state.decisions, context: state.context };
}
