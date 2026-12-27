/**
 * SA4E-445 Vòng 6.2.2 (HM6) — the PARSER of the compaction digest.
 *
 * THE TWO FORMATS IT READS:
 *   1. the NEW frame — `## Objective` … `## Important Context`, with
 *      `### Completed / Active / Blocked` INSIDE `## Work State`;
 *   2. the OLD flat format — `DECISIONS:` + `IMPORTANT CONTEXT:` (the
 *      historical contract of the PHẦN 9 prompt).
 *
 * THE RULES IT KEEPS (they were P0 defects once):
 *   - ORDER-INDEPENDENT (PHẦN 11 / EE9): the parser walks the lines and
 *     switches the bucket on the header it meets — the order does not matter;
 *   - A SENTENCE IS NOT A HEADER (PHẦN 12 / FF4): "Decisions in src/a.ts:10
 *     are not persisted." must stay a sentence of the section it was written
 *     under. A header either ENDS the line or carries its text after a
 *     colon — the title itself is never followed by free text;
 *   - A REPLY WITHOUT A HEADER keeps the old behaviour: the whole reply
 *     becomes the `decisions` (a slightly-off format must not lose content).
 *
 * (Split out of `compaction-summary.ts` — the model + the parser are two
 * concerns; the headers live in `compaction-summary-headers.ts`.)
 */
import {
  LEGACY_HEADERS, matchHeader, matchLegacyHeader, matchSubHeader, SUBTITLE_BUCKETS, TITLE_BUCKETS,
} from './compaction-summary-headers.js';
import { emptySections, type CompactionSections } from './compaction-sections.js';

/**
 * SA4E-454 dot 8.5 Muc 2 — TRUE for the model's ECHOED template line: a bullet
 * that is NOTHING but a parenthesised instruction FROM THE FRAME (live
 * `dfbfb54d`: the digest block shipped `- (what the user ultimately wants)`
 * as "content"). Only the KNOWN template openers count — a parenthesised
 * note with REAL content (e.g. `(the cast is unsafe at line 12)`) survives,
 * and `"(none)"` is the only honest template value kept.
 */
const PLACEHOLDER_OPENERS = [
  'what the user', 'concrete next', 'work already', 'work in flight', 'blockers /',
  'constraints the user', 'choices made', 'file paths referenced', 'critical facts',
  'blocked commands', 'verified commands',
  'hard constraints', 'cannot do', 'must never',
];

export function isPlaceholderBullet(line: string): boolean {
  const t = (line ?? '').trim().replace(/^[-*•]\s*|^\d+[.)]\s*/, '');
  if (!/^\([^)]+\)$/.test(t)) return false;
  const lower = t.toLowerCase();
  if (lower === '(none)') return false;
  return PLACEHOLDER_OPENERS.some((op) => lower.startsWith(`(${op}`));
}

/** Split a reply into its bullet lines (the model may use `-`, `*` or a number). */
function bulletLines(raw: string): string[] {
  const out: string[] = [];
  for (const line of (raw ?? '').split(/\r?\n/)) {
    const t = line.trim();
    if (!t) continue;
    const m = t.match(/^(?:[-*•]|\d+[.)])\s+(.*)$/);
    if (m) { out.push(m[1].trim()); continue; }
    out.push(t);
  }
  return out.filter((l) => l.length > 0 && !isPlaceholderBullet(l));
}

/** The state of the parser (the buckets + the bucket of the current line). */
interface ParseState {
  sections: CompactionSections;
  preamble: string[];
  bucket: keyof CompactionSections | undefined;
  seenHeader: boolean;
}

/** The bucket a header switches to (the inline payload joins the bucket). */
function applyHeader(state: ParseState, header: { title: string; inline: string }): void {
  state.seenHeader = true;
  const bucket = TITLE_BUCKETS[header.title];
  if (!bucket) return;
  state.bucket = bucket;
  if (header.inline) state.sections[bucket].push(...bulletLines(header.inline));
}

/**
 * The bucket a LEGACY header switches to.
 *
 * ORDER-INDEPENDENT (PHẦN 11 / EE9): the legacy headers are read in ANY
 * order — `IMPORTANT CONTEXT:` before `DECISIONS:` yields the same two
 * buckets. (The historical parser used `indexOf` on both headers and LOST
 * the decisions when the context came first.)
 */
function applyLegacyHeader(state: ParseState, header: { title: string; inline: string }): void {
  state.seenHeader = true;
  const bucket = LEGACY_HEADERS[header.title.toUpperCase()];
  if (!bucket) return;
  state.bucket = bucket;
  if (header.inline) state.sections[bucket].push(...bulletLines(header.inline));
}

/** The bucket a sub-header switches to (only inside a `## Work State`). */
function applySubHeader(state: ParseState, header: { title: string; inline: string }): void {
  const bucket = SUBTITLE_BUCKETS[header.title];
  if (!bucket) return;
  state.bucket = bucket;
  if (header.inline) state.sections[bucket].push(...bulletLines(header.inline));
}

/** The bucket of ONE line (the preamble when no header was met yet). */
function pushLine(state: ParseState, line: string): void {
  const target = state.bucket ? state.sections[state.bucket] : state.preamble;
  target.push(...bulletLines(line));
}

/** The result of the parse (the flat legacy fields + the seven sections). */
export interface ParsedCompactionSummary {
  /** The conclusions (the legacy flat field). */
  decisions: string[];
  /** The facts (the legacy flat field). */
  context: string[];
  /** The seven sections of the frame. */
  sections: CompactionSections;
}

/**
 * Parse the LLM reply into the seven sections (the flat fields ride along).
 *
 * @param raw - The reply of the digest call.
 * @returns The decisions + the context + the seven sections.
 */
export function parseCompactionSummary(raw: string): ParsedCompactionSummary {
  const text = (raw ?? '').trim();
  if (!text) return { decisions: [], context: [], sections: emptySections() };
  const state: ParseState = { sections: emptySections(), preamble: [], bucket: undefined, seenHeader: false };
  for (const line of text.split(/\r?\n/)) {
    const legacy = matchLegacyHeader(line);
    if (legacy) { applyLegacyHeader(state, legacy); continue; }
    const header = matchHeader(line);
    if (header) { applyHeader(state, header); continue; }
    const sub = state.seenHeader ? matchSubHeader(line) : undefined;
    if (sub) { applySubHeader(state, sub); continue; }
    const t = line.trim();
    if (t) pushLine(state, t);
  }
  if (!state.seenHeader) return { decisions: state.preamble, context: [], sections: emptySections() };
  return {
    decisions: state.sections.decisions,
    context: state.sections.importantContext,
    sections: state.sections,
  };
}
