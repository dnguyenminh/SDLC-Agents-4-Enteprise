/**
 * SA4E-445 Vòng 6.2.2 (HM6) — the SEVEN SECTIONS of the compaction frame.
 *
 * (Split out of `compaction-summary.ts` — the model, the frame and the parser
 * are three concerns; a shared module also keeps the import graph acyclic:
 * the parser needs the empty frame, the model needs the parser.)
 *
 * SA4E-445 fix #3: added DEAD_ENDS and ALREADY_RUN sections to preserve
 * blocked commands and verified results across compaction cycles.
 *
 * SA4E-445 fix #8: added ROLE_BOUNDARIES section to preserve hard constraints
 * (CANNOT do, MUST, NEVER from agent persona digest) across compaction cycles.
 */

/**
 * The TEN sections of the digest (the frame of the block).
 *
 * `Work State` carries three buckets (`completed` / `active` / `blocked`),
 * plus DEAD_ENDS (blocked commands like python -c denied), ALREADY_RUN
 * (verified commands/results with tkb-* IDs for Temp KB recall), and
 * ROLE_BOUNDARIES (hard constraints from agent persona digest).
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
  /** SA4E-445 fix #3: commands that were blocked/denied (e.g., DANGEROUS_ARG_FORBIDDEN). */
  deadEnds: string[];
  /** SA4E-445 fix #3: commands/results already verified with tkb-* IDs for recall. */
  alreadyRun: string[];
  /** SA4E-445 fix #8: hard constraints from agent persona digest (CANNOT do, MUST, NEVER). */
  roleBoundaries: string[];
}

/** The TWELVE empty buckets of the digest. */
export function emptySections(): CompactionSections {
  return {
    objective: [], requirements: [], decisions: [], completed: [], active: [],
    blocked: [], nextMove: [], relevantFiles: [], importantContext: [],
    deadEnds: [], alreadyRun: [], roleBoundaries: [],
  };
}
