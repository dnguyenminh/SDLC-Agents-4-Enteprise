/**
 * SA4E-445 Vòng 6.2.2 (HM6) — the SEVEN SECTIONS of the compaction frame.
 *
 * (Split out of `compaction-summary.ts` — the model, the frame and the parser
 * are three concerns; a shared module also keeps the import graph acyclic:
 * the parser needs the empty frame, the model needs the parser.)
 */

/**
 * The SEVEN sections of the digest (the frame of the block).
 *
 * `Work State` carries three buckets (`completed` / `active` / `blocked`),
 * so the frame has NINE arrays in total.
 */
export interface CompactionSections {
  /** What the user ultimately wants. */
  objective: string[];
  /** The constraints the user stated. */
  requirements: string[];
  /** The choices that were made. */
  decisions: string[];
  /** The work that is already finished. */
  completed: string[];
  /** The work that is in flight. */
  active: string[];
  /** The blockers / errors. */
  blocked: string[];
  /** The concrete next step. */
  nextMove: string[];
  /** The files the conversation referenced. */
  relevantFiles: string[];
  /** The critical facts, errors and decisions. */
  importantContext: string[];
}

/** The NINE empty buckets of the digest. */
export function emptySections(): CompactionSections {
  return {
    objective: [], requirements: [], decisions: [], completed: [], active: [],
    blocked: [], nextMove: [], relevantFiles: [], importantContext: [],
  };
}
