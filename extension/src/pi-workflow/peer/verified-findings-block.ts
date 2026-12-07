/**
 * SA4E-445 Vòng 2 (P0) — the `[VERIFIED FINDINGS — MANDATORY IN FINAL REPORT]`
 * block of the coordinator prompt.
 *
 * LIVE EVIDENCE (UAT `6b8fcb54` r1): the coordinator DROPPED the verified
 * entry `#653237` (`backend/src/modules/pega/semantic/analyzer-declare.ts:24-27`,
 * `verified: true`) ⇒ the final report said `userMetScopes = 0/4` although the
 * worker really had found the defect. The same round attributed the content of
 * `analyzer-flow.ts:89` to the KB id `#653153` — a KB-ID mismatch.
 *
 * THE BLOCK is built from the FINDINGS INDEX (the machine-readable facts) and
 * it is rendered BEFORE the ROUND lines — the coordinator reads it before it
 * reads the scope table, so a verified finding can never be "forgotten".
 *
 * THE RULES:
 *   - only entries with `verified === true` AND `declaredCount > 0` — a real
 *     finding (`NO FINDINGS` is not a finding);
 *   - only entries with a numeric `kbId` (the coordinator recalls by id);
 *   - the `file:line` comes from the LOCAL copy of the findings text
 *     (`readLocalBody`) — it is NEVER invented; when the body holds no
 *     citation the third field is simply omitted.
 */
import { readLocalBody } from '../session-host/fallback-coordinator-findings.js';
import type { WorkerFindingIndexEntry } from '../session-host/worker-findings-types.js';

/** The header of the block (the exact title the coordinator prompt carries). */
export const VERIFIED_FINDINGS_HEADER = '[VERIFIED FINDINGS — MANDATORY IN FINAL REPORT]';

/** Max lines of the block (the coordinator context is 16K — the block stays short). */
export const MAX_VERIFIED_FINDINGS_LINES = 12;

/** A `path/to/file.ts:line` (or `:24-27`) citation inside the findings body. */
const CITATION_RE = /(?:^|[\s`'"(\[])([\w./\\-]+\.[A-Za-z][A-Za-z0-9]{0,5}:\d+(?:-\d+)?)/;
/** A line that carries the finding ITSELF (the marker of the report protocol). */
const CLAIM_LINE_RE = /(?:^|[\s`'"(\[])(?:FINDING|FINDINGS?)\s*(?:#\d+)?\s*:/i;
/** A SECONDARY mention ("via", "see also", "compared to") — NOT the finding. */
const SECONDARY_RE = /\b(?:via|see\s+also|cf\.|compared\s+to|also\s+(?:in|see)|instead\s+of)\b/i;
/** A host annotation on the line — the citation of that line is NOT trustworthy. */
const ANNOTATED_RE = /\[SYSTEM-CHECK[^\]]*\]/;

/** The citation of a line + the position where it starts. */
function citationOf(line: string): { citation: string; at: number } | undefined {
  const m = CITATION_RE.exec(line);
  if (!m) return undefined;
  const at = m.index + m[0].length - m[1]!.length;
  return { citation: m[1]!, at };
}

/** True when the citation is a SECONDARY mention (not the finding itself). */
function isSecondary(citation: { at: number }, line: string): boolean {
  return SECONDARY_RE.test(line.slice(0, citation.at));
}

/**
 * The citation of the local findings body.
 *
 * THE MEASURED DEFECT (UAT r2): the entry `#653347` really holds
 * `ExprNodeEvaluator.ts:41-43/51-52/104` but the block showed
 * `ExprNodeValidator.ts:56-57` — the FIRST citation of the body was a
 * SECONDARY mention, so the coordinator cited the WRONG file.
 *
 * THE RULES:
 *   - a line with a host annotation (`[SYSTEM-CHECK …]`) is NEVER cited — the
 *     host marked it as NOT read this session;
 *   - the citation of the CLAIM line (the line with the `FINDING` marker) wins;
 *   - a secondary mention ("via", "see also", "compared to") never wins.
 */
function firstCitation(entry: WorkerFindingIndexEntry): string | undefined {
  const body = readLocalBody(entry);
  if (!body) return undefined;
  const cited = body.split(/\r?\n/)
    .filter((line) => !ANNOTATED_RE.test(line))
    .map((line) => ({ line, citation: citationOf(line) }))
    .filter((c): c is { line: string; citation: { citation: string; at: number } } => !!c.citation);
  const claim = cited.find((c) => CLAIM_LINE_RE.test(c.line) && !isSecondary(c.citation, c.line));
  const first = cited.find((c) => !isSecondary(c.citation, c.line));
  return (claim ?? first)?.citation.citation;
}

/** One line of the block: `#<kbId> | <scope> | <file:line>`. */
function verifiedLine(entry: WorkerFindingIndexEntry): string {
  const citation = firstCitation(entry);
  const head = `#${entry.kbId} | ${entry.scope}`;
  return citation ? `${head} | ${citation}` : head;
}

/** True when the entry is a REAL verified finding (not `NO FINDINGS`, not unverified). */
function isMandatoryFinding(entry: WorkerFindingIndexEntry): boolean {
  if (entry.verified !== true) return false;
  if ((entry.declaredCount ?? 0) <= 0) return false;
  return typeof entry.kbId === 'number';
}

/** The note of the entries that did NOT fit into the block (never a silent cut). */
function overflowNote(hidden: number): string {
  return `… +${hidden} more verified findings — recall them by #id (NEVER drop one)`;
}

/**
 * The block of the mandatory verified findings.
 *
 * @returns the block, or `undefined` when there is nothing to list (the prompt
 * stays short — an empty block is never rendered).
 */
export function buildVerifiedFindingsBlock(index: readonly WorkerFindingIndexEntry[]): string | undefined {
  const rows = index.filter(isMandatoryFinding);
  if (rows.length === 0) return undefined;
  const shown = rows.slice(0, MAX_VERIFIED_FINDINGS_LINES).map(verifiedLine);
  const hidden = rows.length - shown.length;
  const lines = [VERIFIED_FINDINGS_HEADER, ...shown];
  if (hidden > 0) lines.push(overflowNote(hidden));
  return lines.join('\n');
}
