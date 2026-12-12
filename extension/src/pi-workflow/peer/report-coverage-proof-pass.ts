/**
 * SA4E-454 M2 (bit H4) — the LINE-COVERAGE GATE of the report sanitizer.
 *
 * The H4 hole: a model reads 50 of 200 lines yet reports "đã đọc toàn bộ file
 * X / fully reviewed" (the lazy/partial-read hallucination — the live UAT
 * `WaitForText.ts:21` case reviewed a slice and declared the file clean).
 *
 * THE RULE (RFC §2): the [lineStart, lineEnd] intervals of the session +
 * worker ledgers are merged per file and compared with the REAL line count on
 * disk. A WHOLE-FILE claim over a file whose covered/total < 0.80 is labelled:
 *   `[SYSTEM-CHECK PARTIAL-READ — ledger recorded M/N lines (P%)]`.
 * Anti-FP: a NARROW citation (`file:15-25`) is a scoped claim, never a
 * whole-file one; ≥ 80% covered is enough; proposals/denials/already-noted
 * lines are skipped (the shared claim-gate rules); no sessionId ⇒ no gate.
 */
import { isFileToken } from './report-system-check-paths.js';
import { coverageForFile } from './report-ledger-merge.js';
import { FUTURE_PROPOSAL_RE, isSkippedByClaimGates } from './report-claim-antifp.js';

/**
 * A WHOLE-FILE claim (both languages; a bare "toàn bộ" is NOT enough).
 * JS `\b` treats Vietnamese letters as NON-word chars, so the Vietnamese
 * phrases live in their own \b-free branch (they are specific enough).
 */
const WHOLE_FILE_RE =
  /\b(?:fully\s+(?:read|reviewed|checked)|read\s+(?:it\s+)?fully|entire\s+file|whole\s+file|file\s+fully)\b|(?:đã\s+đọc\s+toàn\s+bộ|đọc\s+toàn\s+bộ\s+file|kiểm\s+tra\s+toàn\s+bộ\s+file|đã\s+(?:xem|review)\s+toàn\s+bộ\s+file|toàn\s+bộ\s+file)/i;

/** A NARROW citation (`file:15`, `file:15-25`) — the claim is scoped, skip. */
const NARROW_CITATION_RE = /:\d+(?:\s*[-–—]\s*\d+)?/;

/** The coverage ratio a whole-file claim must reach to stay unlabelled. */
const WHOLE_FILE_THRESHOLD = 0.8;

/** The marker this pass appends (exported for the tests + the tier-1 gate). */
export const partialReadNote = (covered: number, total: number, pct: number): string =>
  `[SYSTEM-CHECK PARTIAL-READ — ledger recorded ${covered}/${total} lines (${pct}%)]`;

/**
 * The FILE tokens of a claim line. A candidate must END on a word char, so
 * the sentence period is never swallowed (`src/a.ts.` ⇒ `src/a.ts` — the
 * shared `extractFileTokens` drops such a token entirely).
 */
const COVERAGE_TOKEN_RE = /[A-Za-z0-9_.\-/\\]*[A-Za-z0-9_]/g;

/** The file tokens of one line (the shared `isFileToken` filter). */
function fileTokensOf(line: string): string[] {
  const out: string[] = [];
  for (const m of line.matchAll(COVERAGE_TOKEN_RE)) {
    if (isFileToken(m[0])) out.push(m[0]);
  }
  return out;
}

/** The first file token of the line that is NOT sufficiently covered. */
function uncoveredFileOf(
  line: string, sessionId: string, workspaceRoot: string,
): { covered: number; total: number } | undefined {
  for (const token of fileTokensOf(line)) {
    const cov = coverageForFile(sessionId, workspaceRoot, token);
    if (!cov || cov.total <= 0) continue;
    if (cov.covered / cov.total < WHOLE_FILE_THRESHOLD) return cov;
  }
  return undefined;
}

/**
 * The Line-Coverage Gate: label every unsupported whole-file claim.
 * SOFT and IN-BAND (the sentence is never removed). Returns the markers added.
 */
export function downgradePartialReadClaims(
  lines: readonly string[], out: string[], workspaceRoot: string, sessionId?: string,
): number {
  if (!sessionId) return 0;
  let labelled = 0;
  for (let i = 0; i < lines.length; i++) {
    if (isSkippedByClaimGates(lines[i]!, out[i]) || FUTURE_PROPOSAL_RE.test(lines[i]!)) continue;
    if (!WHOLE_FILE_RE.test(lines[i]!) || NARROW_CITATION_RE.test(lines[i]!)) continue;
    const cov = uncoveredFileOf(lines[i]!, sessionId, workspaceRoot);
    if (!cov) continue;
    const pct = Math.floor((cov.covered / cov.total) * 100);
    out[i] = `${out[i]} ${partialReadNote(cov.covered, cov.total, pct)}`;
    labelled++;
  }
  return labelled;
}
