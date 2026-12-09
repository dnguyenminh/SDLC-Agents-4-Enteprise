/**
 * SA4E-445 P18 (JJ16) — system-check label helpers.
 * Extracted from report-sanitize.ts to keep functions ≤20 lines.
 *
 * SA4E-445 Vòng 6.2 (HM1) — THE FALSE-POSITIVE LABELS ARE GONE.
 *
 * LIVE EVIDENCE (session `2516e41f-8551-47cc-964d-53207d08d452`): 13 scope
 * labels were attached, 10 of them FALSE — a worker that said "I could not
 * re-read `node_modules/pino`" was labelled as if it HAD read the file, and a
 * worker that read `e2e/src/cast.ts` was labelled because it wrote the BARE
 * name `cast.ts`. The path algebra lives in `report-system-check-paths.ts`.
 */
import { DENIAL_RE } from './report-block-downgrade.js';
import {
  extractFileTokens, getVerifiedPaths, isVerifiedPath, type VerifiedPaths,
} from './report-system-check-paths.js';

export { getVerifiedPaths } from './report-system-check-paths.js';

/** Keywords that indicate a path was "checked/read/reviewed". */
const READ_KEYWORDS = /\b(?:checked|read|reviewed)\b/i;

/** Keywords that indicate a path "failed/evicted/aborted/no-result". */
const FAILURE_KEYWORDS = /\b(?:failed|evicted|aborted|no-result)\b/i;

/**
 * SA4E-445 Vòng 6.2 (HM1) — the LOCAL denial patterns of the scope labels.
 *
 * `DENIAL_RE` (the shared one) does NOT cover `could not re-read`,
 * `not read this session`, `not actually read this session` nor
 * `marked unverified` ⇒ the worker that SAYS it could not read a file was
 * labelled as if it HAD read it (10 false labels on the live session).
 */
const NEGATION_RE =
  /\b(?:could\s+not\s+re-?read|could\s+not\s+verify|cannot\s+verify|not\s+(?:actually\s+)?read\s+this\s+session|marked\s+unverified|did\s+not\s+read|never\s+read)\b/i;

/** True when the line must NOT be labelled (a denial or an existing label). */
function isSkippedLine(line: string): boolean {
  if (line.includes('[SYSTEM-CHECK')) return true;
  return DENIAL_RE.test(line) || NEGATION_RE.test(line);
}

/** The FIRST unverified file token of a line (undefined when all are verified). */
function firstUnverified(line: string, verified: VerifiedPaths): string | undefined {
  for (const token of extractFileTokens(line)) {
    if (!isVerifiedPath(token, verified.paths, verified.basenames)) return token;
  }
  return undefined;
}

/** Process a single line for read-pattern matches: label if NOT verified. */
function processReadMatches(line: string, verified: VerifiedPaths): string {
  if (!READ_KEYWORDS.test(line)) return line;
  if (!firstUnverified(line, verified)) return line;
  return `${line} [SYSTEM-CHECK: not read this session]`;
}

/** Process a single line for failure-pattern matches: label if verified. */
function processFailureMatches(line: string, verified: VerifiedPaths): string {
  if (!FAILURE_KEYWORDS.test(line)) return line;
  const hit = extractFileTokens(line).find((t) => isVerifiedPath(t, verified.paths, verified.basenames));
  if (!hit) return line;
  if (line.includes('[SYSTEM-CHECK: read OK]')) return line;
  return `${line} [SYSTEM-CHECK: read OK]`;
}

/** SA4E-445 P18 (JJ16) — add system-check labels to report scope descriptions. */
export function addSystemChecks(text: string, workspaceRoot: string, sessionId?: string): string {
  if (!sessionId) return text;
  const verified = getVerifiedPaths(sessionId, workspaceRoot);
  const out: string[] = [];
  for (const line of text.split('\n')) {
    if (isSkippedLine(line)) { out.push(line); continue; }
    let newLine = processReadMatches(line, verified);
    newLine = processFailureMatches(newLine, verified);
    out.push(newLine);
  }
  return out.join('\n');
}
