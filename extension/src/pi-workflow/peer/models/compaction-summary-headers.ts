/**
 * SA4E-445 Vòng 6.2.2 (HM6) — the HEADERS of the compaction digest.
 *
 * (Split out of `compaction-summary-parse.ts` — the headers + the parser are
 * two concerns; the file must stay inside the 200-line repo standard.)
 *
 * THE THREE HEADER FAMILIES:
 *   1. the NEW frame — `## Objective` … `## Important Context`;
 *   2. the LEGACY flat format — `DECISIONS:` + `IMPORTANT CONTEXT:` (the
 *      historical contract of the PHẦN 9 prompt);
 *   3. the `Work State` sub-headers — `### Completed / Active / Blocked`.
 *
 * THE RULE OF A HEADER (PHẦN 12 / FF4): a header either ENDS the line or
 * carries its text after a colon — the title itself is never followed by
 * free text. That is why "Decisions in src/a.ts:10 are not persisted." stays
 * a SENTENCE of the section it was written under.
 */
import { COMPACTION_SECTION_TITLES } from '../../../shared/compaction-sections.js';
import type { CompactionSections } from './compaction-sections.js';

/** The bucket every section title maps to. */
export const TITLE_BUCKETS: Record<string, keyof CompactionSections> = {
  Objective: 'objective',
  Requirements: 'requirements',
  Decisions: 'decisions',
  'Work State': 'active',
  'Next Move': 'nextMove',
  'Relevant Files': 'relevantFiles',
  'Important Context': 'importantContext',
  'Dead Ends': 'deadEnds',
  'Already Run': 'alreadyRun',
  'Role Boundaries': 'roleBoundaries',
};

/** The bucket every `Work State` sub-title maps to. */
export const SUBTITLE_BUCKETS: Record<string, keyof CompactionSections> = {
  Completed: 'completed',
  Active: 'active',
  Blocked: 'blocked',
};

/**
 * The LEGACY flat headers (the historical 2-section format).
 *
 * They are the aliases of `## Decisions` + `## Important Context` — the
 * prompt asks for the markdown frame, but a model that answers with the
 * old format must still be understood (backward compatibility 100 %).
 */
export const LEGACY_HEADERS: Record<string, keyof CompactionSections> = {
  DECISIONS: 'decisions',
  'IMPORTANT CONTEXT': 'importantContext',
};

/** The titles of the frame that carry a bucket (the frame + the mapping). */
const FRAME_TITLES = COMPACTION_SECTION_TITLES.filter((title) => TITLE_BUCKETS[title] !== undefined);

/** A section header (the title may carry markdown + an inline payload). */
const HEADER_RE = new RegExp(
  `^\\s*(?:#{1,6}\\s*)?(?:\\*\\*)?\\s*(${FRAME_TITLES.join('|')})\\s*(?:\\*\\*)?\\s*(?::\\s*(.*?))?\\s*$`,
  'i',
);

/** A sub-header of the `Work State` section. */
const SUBHEADER_RE = new RegExp(
  '^\\s*(?:#{1,6}\\s*)?(?:\\*\\*)?\\s*(Completed|Active|Blocked)\\s*(?:\\*\\*)?\\s*(?::\\s*(.*?))?\\s*$',
  'i',
);

/** A LEGACY header (`DECISIONS:` / `IMPORTANT CONTEXT:` — no markdown marker). */
const LEGACY_RE = new RegExp(
  `^\\s*(${Object.keys(LEGACY_HEADERS).join('|')})\\s*:\\s*(.*)$`,
  'i',
);

/** The canonical spelling of a matched title (the lookup is case-insensitive). */
function canonicalTitle(matched: string, buckets: Record<string, keyof CompactionSections>): string {
  const lower = matched.trim().toLowerCase();
  for (const title of Object.keys(buckets)) {
    if (title.toLowerCase() === lower) return title;
  }
  return matched.trim();
}

/** The header a line carries (the title + its inline payload). */
export function matchHeader(line: string): { title: string; inline: string } | undefined {
  const m = line.match(HEADER_RE);
  if (!m) return undefined;
  return { title: canonicalTitle(m[1]!, TITLE_BUCKETS), inline: (m[2] ?? '').trim() };
}

/** The LEGACY header a line carries (`DECISIONS:` / `IMPORTANT CONTEXT:`). */
export function matchLegacyHeader(line: string): { title: string; inline: string } | undefined {
  const m = line.match(LEGACY_RE);
  if (!m) return undefined;
  return { title: canonicalTitle(m[1]!, LEGACY_HEADERS), inline: (m[2] ?? '').trim() };
}

/** The sub-header a line carries (the title + its inline payload). */
export function matchSubHeader(line: string): { title: string; inline: string } | undefined {
  const m = line.match(SUBHEADER_RE);
  if (!m) return undefined;
  return { title: canonicalTitle(m[1]!, SUBTITLE_BUCKETS), inline: (m[2] ?? '').trim() };
}
