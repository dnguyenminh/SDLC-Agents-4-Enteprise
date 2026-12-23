/**
 * SA4E-445 Vòng 6.2.2 (HM6) — THE ONE SOURCE OF TRUTH of the compaction frame.
 *
 * THREE mechanisms of the repo speak the SAME 10-section language (was 7):
 *   - the SDLC Chat compaction prompt (`chat/compact/CompactService/ops.ts`);
 *   - the pi-agent summarizer prompt (`pi-agent/summarizer.ts`);
 *   - the worker compaction digest prompt
 *     (`pi-workflow/peer/worker-compaction-digest-sections.ts`).
 *
 * They used to carry THREE COPIES of the same 19-line skeleton ⇒ a change in
 * one place silently drifted away from the other two (the digest spoke a
 * 2-section language while the two chat prompts spoke the 7-section one).
 * This module is the single frame every prompt spreads.
 *
 * SA4E-445 fix #3: added DEAD ENDS / BLOCKED and ALREADY RUN / VERIFIED
 * sections to preserve blocked commands and verified results across compaction.
 *
 * SA4E-445 fix #8: added ROLE BOUNDARIES section to preserve hard constraints
 * (CANNOT do, MUST, NEVER from agent persona digest) across compaction cycles.
 */

/** The titles of the 10 sections (the order of the block). */
export const COMPACTION_SECTION_TITLES = [
  'Objective', 'Requirements', 'Decisions', 'Work State',
  'Next Move', 'Relevant Files', 'Important Context',
  'Dead Ends', 'Already Run', 'Role Boundaries',
] as const;

/**
 * The skeleton markdown of the frame (25 lines — the shared shape).
 *
 * The placeholder lines are the INSTRUCTIONS of the frame, not content: the
 * caller replaces them with the real items (or drops them).
 */
const COMPACTION_SECTION_SKELETON: readonly string[] = [
  '## Objective',
  '- (what the user ultimately wants)',
  '## Requirements',
  '- (constraints the user stated: must / never / required / avoid)',
  '## Decisions',
  '- (choices made: decided / chose / will use)',
  '## Work State',
  '### Completed',
  '- (work already finished)',
  '### Active',
  '- (work in flight / current task)',
  '### Blocked',
  '- (blockers / errors, or "(none)")',
  '## Next Move',
  '- (concrete next step)',
  '## Relevant Files',
  '- (file paths referenced)',
  '## Important Context',
  '- (critical facts, errors, decisions)',
  '## Dead Ends',
  '- (blocked commands: python -c denied, write disabled, etc.)',
  '## Already Run',
  '- (verified commands + tkb-* IDs for Temp KB recall)',
  '## Role Boundaries',
  '- (hard constraints: CANNOT do, MUST, NEVER from agent digest)',
];

/**
 * The skeleton markdown of the frame — a FRESH copy (the caller may edit it).
 *
 * @returns The 25 lines of the shared frame (never the shared array itself).
 */
export function compactionSectionSkeleton(): string[] {
  return [...COMPACTION_SECTION_SKELETON];
}
