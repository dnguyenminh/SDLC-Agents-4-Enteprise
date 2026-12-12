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
 *   - an entry the report ALREADY carries (`#<kbId>`, or the main file AND the
 *     file cited in the body) is NOT appended again ⇒ the guard is IDEMPOTENT;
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

/**
 * A source file mentioned in a text — the c3 `SOURCE_FILE_RE` family.
 *
 * SA4E-451 — the appendix and the scorecard c3 MUST answer "is this finding
 * already in the report?" with the SAME main file. The old rule (the first
 * CITED file) and the c3 rule (the first MENTIONED file) disagreed on the
 * live r16 row #656668 (`ExprOperators.ts` vs `PegaExpressionAst.ts`) ⇒ the
 * appendix thought the finding was present while c3 charged I2 for dropping
 * it. The appendix now follows c3 (the measurement is NOT changed — the
 * scorecard scripts are immutable).
 */
const SOURCE_FILE_RE = /([A-Za-z0-9_@./\\-]+\.(?:tsx|jsx|mjs|cjs|ts|js|json|md|py|go|java|rb|cs|sql|ya?ml|sh))/;

/** A code extension (the localPath fallback of c3). */
const CODE_EXT_RE = /\.(?:tsx|jsx|mjs|cjs|ts|js|py|go|java|rb|cs|sql|ya?ml|sh)$/i;

/** True when the entry is a REAL verified finding (not `NO FINDINGS`, not unverified). */
function isMandatoryFinding(entry: WorkerFindingIndexEntry): boolean {
  if (entry.verified !== true) return false;
  if ((entry.declaredCount ?? 0) <= 0) return false;
  return entry.kbId !== null;
}

/** The first line of the body that carries a `file.ext:line` citation. */
function citationLine(body: string): string | undefined {
  return body.split(/\r?\n/).find((line) => CITATION_RE.test(line));
}

/** The first non-empty line of the body. */
function firstTextLine(body: string): string | undefined {
  return body.split(/\r?\n/).find((line) => line.trim().length > 0);
}

/** The FIRST source file mentioned in a text (c3 `firstSourceFile`). */
function firstSourceFile(text: string): string | undefined {
  return SOURCE_FILE_RE.exec(text ?? '')?.[1];
}

/**
 * The main file name of an entry — the c3 `mainFileOf` semantics (ONE answer).
 *
 * The order is the c3 order: the finding body ⇒ the scope ⇒ the local path.
 *
 * @param entry - The index row
 * @param body - The local copy of the findings text
 */
export function mainFileName(entry: WorkerFindingIndexEntry, body: string): string | undefined {
  const fromBody = firstSourceFile(body);
  if (fromBody) return path.basename(fromBody.replace(/\\/g, '/'));
  const fromScope = firstSourceFile(entry.scope ?? '');
  if (fromScope) return path.basename(fromScope.replace(/\\/g, '/'));
  const local = entry.localPath ?? '';
  if (CODE_EXT_RE.test(local)) return path.basename(local.replace(/\\/g, '/'));
  return undefined;
}

/** The file name CITED in the body (the first citation line). */
function citedFileName(body: string): string | undefined {
  const cited = citationLine(body);
  if (cited === undefined) return undefined;
  const file = firstSourceFile(cited);
  return file ? path.basename(file.replace(/\\/g, '/')) : undefined;
}

/**
 * True when the report ALREADY carries the entry.
 *
 * SA4E-451 F3 — the MAIN FILE ALONE was too weak: the report can mention the
 * main file of a finding while CARRYING A DIFFERENT finding (the live r16 row
 * #656668: main `ExprOperators.ts`, citation `PegaExpressionAst.ts`) ⇒ the
 * guard suppressed the appendix ⇒ the finding stayed invisible to the user.
 *
 * THE RULE: the entry is present when the report carries its `#kbId`, or when
 * it carries BOTH the main file AND the file CITED in the body. A body with
 * NO citation keeps the old behaviour (the main file only) — there is nothing
 * to cross-check, and the old behaviour is the contract of SA4E-445 AC3.
 *
 * @param reportLower - The lower-cased report text
 * @param entry - The index row
 * @param mainFile - The main file of the entry (c3 order)
 * @param body - The local copy of the findings text
 */
function alreadyPresent(
  reportLower: string,
  entry: WorkerFindingIndexEntry,
  mainFile?: string,
  body?: string,
): boolean {
  if (new RegExp(`#${entry.kbId}(?!\\d)`).test(reportLower)) return true;
  if (!mainFile) return false;
  const cited = body === undefined ? undefined : citedFileName(body);
  if (!cited) return reportLower.includes(mainFile.toLowerCase());
  return reportLower.includes(mainFile.toLowerCase()) && reportLower.includes(cited.toLowerCase());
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
    if (alreadyPresent(reportLower, entry, mainFile, body)) continue;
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
