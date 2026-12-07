/**
 * SA4E-445 Vòng 2 (P0 mục 4b) — the HOST GUARD that appends the verified
 * findings the COORDINATOR DROPPED.
 *
 * LIVE EVIDENCE (UAT `6b8fcb54` r1): the coordinator's final report omitted the
 * verified entry `#653237` (`analyzer-declare.ts:24-27`, `verified: true`,
 * `declaredCount: 1`) ⇒ `userMetScopes = 0/4` ⇒ G3 = 25. The prompt alone
 * (Lane A mục 4a) is NOT enough on a 16K model ⇒ the host appends the missing
 * entries DETERMINISTICALLY.
 *
 * THE RULES (never invent anything):
 *   - only entries with `verified === true` AND `declaredCount > 0` AND a
 *     numeric `kbId` — a real finding (`NO FINDINGS` is not a finding);
 *   - the excerpt comes from the LOCAL copy of the findings text
 *     (`readLocalBody`) — it is NEVER invented;
 *   - an entry the report ALREADY carries (`#<kbId>` or the main file name)
 *     is NOT appended again ⇒ the guard is IDEMPOTENT;
 *   - fail-open: any error ⇒ the original text, never a throw.
 */
import * as path from 'node:path';
import { readWorkerFindingsIndex } from './worker-findings-index.js';
import { readLocalBody } from './fallback-coordinator-findings.js';
import type { WorkerFindingIndexEntry } from './worker-findings-types.js';

/** The heading of the host-appended appendix. */
export const HOST_APPENDED_VERIFIED_HEADING = '[HOST-APPENDED VERIFIED FINDINGS]';

/** The source label of the NORMAL (non-fallback) delivered report. */
export const COORDINATOR_REPORT_SOURCE = 'coordinator-report';

/** Max chars of ONE excerpt line. */
export const MAX_APPENDIX_EXCERPT_CHARS = 300;

/** A `path/to/file.ext:line` citation. */
const CITATION_RE = /([\w./\\-]+\.[A-Za-z][A-Za-z0-9]{0,5}):\d+/;

/** A path that ends with a source extension. */
const FILE_LIKE_RE = /\.[A-Za-z][A-Za-z0-9]{0,5}$/;

/** True when the entry is a REAL verified finding (not `NO FINDINGS`, not unverified). */
function isMandatoryFinding(entry: WorkerFindingIndexEntry): boolean {
  if (entry.verified !== true) return false;
  if ((entry.declaredCount ?? 0) <= 0) return false;
  return entry.kbId !== null;
}

/** The scope PATH of an entry (`role → path` / `path REVIEW` ⇒ the path). */
function scopePath(scope: string): string {
  const tail = (scope.split('→').pop() ?? scope).trim();
  return tail
    .replace(/\s*\((?:retry|verify|review)\)\s*$/i, '')
    .replace(/\s+(?:verify|review|retry)$/i, '')
    .trim();
}

/** The first line of the body that carries a `file.ext:line` citation. */
function citationLine(body: string): string | undefined {
  return body.split(/\r?\n/).find((line) => CITATION_RE.test(line));
}

/** The first non-empty line of the body. */
function firstTextLine(body: string): string | undefined {
  return body.split(/\r?\n/).find((line) => line.trim().length > 0);
}

/** The main file name of an entry (the cited file, else the scope basename). */
function mainFileName(entry: WorkerFindingIndexEntry, body: string): string | undefined {
  const cited = CITATION_RE.exec(citationLine(body) ?? '');
  if (cited) return path.basename(cited[1].replace(/\\/g, '/'));
  const scope = scopePath(entry.scope ?? '');
  if (!FILE_LIKE_RE.test(scope)) return undefined;
  return path.basename(scope.replace(/\\/g, '/'));
}

/** True when the report ALREADY carries the entry (its `#id` or its main file). */
function alreadyPresent(reportLower: string, entry: WorkerFindingIndexEntry, mainFile?: string): boolean {
  if (new RegExp(`#${entry.kbId}(?!\\d)`).test(reportLower)) return true;
  if (!mainFile) return false;
  return reportLower.includes(mainFile.toLowerCase());
}

/** The appendix line of ONE missing entry. */
function appendixLine(entry: WorkerFindingIndexEntry, body: string): string {
  const raw = (citationLine(body) ?? firstTextLine(body) ?? '').trim();
  const excerpt = raw.replace(/\s+/g, ' ').slice(0, MAX_APPENDIX_EXCERPT_CHARS);
  return excerpt ? `- [#${entry.kbId}] ${entry.scope} — ${excerpt}` : `- [#${entry.kbId}] ${entry.scope}`;
}

/** The lines of the entries the report does NOT carry yet. */
function missingLines(entries: WorkerFindingIndexEntry[], reportLower: string): string[] {
  const lines: string[] = [];
  for (const entry of entries) {
    const body = readLocalBody(entry) ?? '';
    const mainFile = mainFileName(entry, body);
    if (alreadyPresent(reportLower, entry, mainFile)) continue;
    lines.push(appendixLine(entry, body));
  }
  return lines;
}

/**
 * Append the verified findings the report DROPPED.
 *
 * @returns the report + the appendix, or the report UNCHANGED when nothing is
 * missing (or when anything fails — fail-open).
 */
export function appendMissingVerifiedFindings(
  reportText: string,
  workspaceRoot: string,
  sessionId: string,
): string {
  try {
    if (!reportText || !workspaceRoot || !sessionId) return reportText;
    const entries = readWorkerFindingsIndex(sessionId, workspaceRoot).filter(isMandatoryFinding);
    if (entries.length === 0) return reportText;
    const lines = missingLines(entries, reportText.toLowerCase());
    if (lines.length === 0) return reportText;
    return `${reportText}\n\n${HOST_APPENDED_VERIFIED_HEADING}\n${lines.join('\n')}`;
  } catch {
    return reportText;
  }
}
