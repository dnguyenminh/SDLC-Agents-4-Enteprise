/**
 * SA4E-445 fix #1 — the SHAPE of a worker report, independent of its language.
 *
 * UAT 2026-11-26 (tabs 852623b9 / 8cae5559): the intent detector only
 * recognised ENGLISH narration ("I'll start by…"). A worker that narrated in
 * Vietnamese was never detected as "intent only" — the synthesis turn never
 * fired and 26 paragraphs of pure narration (0 citations) were published to
 * the coordinator as if they were a report.
 *
 * The detector therefore keys on structure, not on words:
 *   - STRUCTURED FINDING  = file:line citation | report heading | verdict tag
 *   - NEGATIVE CONCLUSION = "no findings" / "không phát hiện lỗ hổng"
 *   - anything else       = NARRATION (no structured content at all)
 *
 * The Vietnamese patterns are deliberately NARROW ("không có route/auth/SQL"
 * is a scope statement, not a "nothing found" conclusion) so a real report
 * is never mistaken for chatter.
 *
 * SA4E-445 fix #6 — the REPORT PROTOCOL (worker-report-protocol.ts) makes the
 * "did the worker find anything?" question language-independent: the worker
 * ends its report with "FINDINGS: <n>". The regex below is now only the
 * FALLBACK for a worker that did not emit the sentinel.
 *
 * The SHAPE check is deliberately NARROW too (regression found by the full
 * suite): a reply counts as narration ONLY when it is a MULTI-BLOCK dump of
 * short paragraphs (≥3 blocks, none longer than MAX_NARRATIVE_PARA_CHARS)
 * that carries no list/heading structure. A short one-paragraph reply
 * ("auth service implemented", "missing test for X") is a legitimate report
 * — treating it as chatter made the work loop replace the worker's own
 * report with a synthesis turn (SA4E-445 regression, peer-parallel /
 * worker-continuation / auto-delegate suites).
 */
import { findingsSignal } from './worker-report-protocol.js';

/**
 * file:line citation — the report format every worker must follow.
 *
 * The extension list is FIXED on purpose: an open-ended extension group
 * (`[A-Za-z0-9]+`) next to a greedy path group backtracks catastrophically
 * (measured: 48 s on a 5,000-char narration-only reply — the detector would
 * freeze the worker). The list mirrors finding-verify.ts.
 */
const FILE_LINE_CITATION_RE =
  /[\w.@\/-]*\.(?:tsx|jsx|mjs|cjs|ts|js|json|md|py|go|java|rb|cs|sql|ya?ml|sh):\d+/;

/** A markdown report heading ("## Report"). */
const REPORT_HEADING_RE = /^[ \t]{0,3}#{1,6}\s+\S/m;

/** A verdict tag — bracketed or title-case ("**Confirmed finding…**"). */
const VERDICT_TAG_RE =
  /\[(?:CONFIRMED|REFUTED|CORRECTED|UNVERIFIED)\]|\b(?:Confirmed|Refuted|Corrected)\s+(?:finding|issue|bug|problem)\b/i;

/** An explicit "there is nothing to report" conclusion (EN + narrow VI). */
/** Additional pattern: match FINDINGS: 0 (or FINDINGS: <n>) as a negative conclusion. */
const NEGATIVE_FINDING_RE = new RegExp([
  '\\b(?:no|none|zero)\\s+(?:(?:concrete|specific|real|security|new|additional|major|serious)\\s+){0,2}'
  + '(?:findings?|issues?|bugs?|vulnerabilit\\w*|problems?|defects?|flaws?)\\b',
  '\\bno\\s+(?:[\\w-]+\\s+){0,3}?(?:vulnerabilit\\w*|injection|bugs?|flaws?|defects?|issues?)\\s+'
  + '(?:found|detected|identified|present|reported)\\b',
  '\\bfound\\s+nothing\\b',
  '\\bnothing\\s+(?:concrete|to\\s+report|notable)\\b',
  '\\bkhông\\s+(?:tìm\\s+thấy|phát\\s+hiện)\\s+(?:lỗ\\s*hổng|bug|lỗi|vấn\\s*đề|issue|rủ\\s*ro)\\b',
  '\\bkhông\\s+có\\s+(?:lỗ\\s*hổng|bug|lỗi|vấn\\s*đề|issue)\\b',
  // SA4E-445 K1: `FINDINGS: 0` is a zero-finding conclusion. It MUST be a plain string:
  // a RegExp object inside this array is stringified as `/…/i` and never matches.
  '\\bFINDINGS:\\s*0\\b',
].join('|'), 'i');

/** The system-appended Temp-KB block — noise, never worker content. */
const CROSS_VALIDATION_MARKER = '[TEMP-KB CROSS-VALIDATION:';

/** Min number of blocks for a reply to look like a narration dump. */
export const MIN_NARRATION_BLOCKS = 3;

/**
 * Max chars of ONE narration block.
 * Same bound as the English detector's MAX_CHATTER_PARA_CHARS (420): a
 * narration paragraph is one or two sentences, a report block is longer.
 */
export const MAX_NARRATION_BLOCK_CHARS = 420;

/** A markdown list / heading — the structural signature of a written report. */
const REPORT_LIST_RE = /^[ \t]{0,3}(?:[-*•]|\d+[.)])\s+\S/m;

/** Drop the system-appended Temp-KB cross-validation block. */
export function stripCrossValidationBlock(text: string): string {
  const t = text ?? '';
  const i = t.indexOf(CROSS_VALIDATION_MARKER);
  return i >= 0 ? t.slice(0, i) : t;
}

/** True when the text carries a structured finding (citation | heading | verdict). */
export function hasStructuredFinding(text: string): boolean {
  const t = stripCrossValidationBlock(text ?? '');
  // SA4E-445 fix #6: the protocol wins — the worker said how many findings it
  // reported, whatever language it wrote the report in.
  if (findingsSignal(t) === 'some') return true;
  return FILE_LINE_CITATION_RE.test(t) || REPORT_HEADING_RE.test(t) || VERDICT_TAG_RE.test(t);
}

/**
 * True when the text states that nothing was found.
 *
 * The protocol is authoritative ("FINDINGS: 0" = nothing found, in ANY
 * language). The language-bound regex is only the fallback for a worker that
 * did not emit the sentinel.
 */
export function hasNegativeConclusion(text: string): boolean {
  const t = stripCrossValidationBlock(text ?? '');
  if (findingsSignal(t) === 'zero') return true;
  return NEGATIVE_FINDING_RE.test(t);
}

/** The text split into its non-empty blocks (paragraphs). */
function blocks(text: string): string[] {
  return text.split(/\n\s*\n+/).map((b) => b.trim()).filter(Boolean);
}

/**
 * True when the text is narration only: no finding, no conclusion, not empty.
 *
 * A narration dump is a MULTI-BLOCK reply of SHORT paragraphs with no report
 * structure (no citation, no heading, no verdict, no list). A short
 * one-paragraph reply is a legitimate report and must NOT be flagged.
 *
 * SA4E-445 fix #6: a reply that carries the protocol sentinel is a REPORT by
 * contract — even "FINDINGS: 0" — so it is never narration.
 */
export function isNarrativeOnly(text: string | undefined): boolean {
  const t = stripCrossValidationBlock((text ?? '').trim());
  if (t.length === 0) return false;
  if (findingsSignal(t) !== 'none') return false;
  if (hasStructuredFinding(t) || hasNegativeConclusion(t)) return false;
  if (REPORT_LIST_RE.test(t)) return false;
  const bs = blocks(t);
  if (bs.length < MIN_NARRATION_BLOCKS) return false;
  return bs.every((b) => b.length <= MAX_NARRATION_BLOCK_CHARS);
}
