/**
 * SA4E-445 P18 (JJ16) — system-check label helpers.
 * Extracted from report-sanitize.ts to keep functions ≤20 lines.
 */
import { verifiedReadFilesWithRanges } from './worker-read-coverage.js';

/** Get verified paths from the evidence ledger. */
export function getVerifiedPaths(sessionId: string, workspaceRoot: string): Set<string> {
  const verified = verifiedReadFilesWithRanges(sessionId, workspaceRoot);
  return new Set(verified.map((r) => r.path));
}

/** File path pattern — matches paths like src/pi-workflow/peer/A.ts */
const PATH_PATTERN = /[A-Za-z0-9_.\-\/\\]+\.[A-Za-z0-9]+/g;

/** Keywords that indicate a path was "checked/read/reviewed". */
const READ_KEYWORDS = /\b(?:checked|read|reviewed)\b/i;

/** Keywords that indicate a path "failed/evicted/aborted/no-result". */
const FAILURE_KEYWORDS = /\b(?:failed|evicted|aborted|no-result)\b/i;

/** Extract all file paths from a line. */
function extractPaths(line: string): string[] {
  const matches = line.match(PATH_PATTERN);
  return matches ?? [];
}

/** Process a single line for read-pattern matches: label if NOT verified. */
function processReadMatches(line: string, verifiedPaths: Set<string>): string {
  if (!READ_KEYWORDS.test(line)) return line;
  let newLine = line;
  const paths = extractPaths(line);
  for (const path of paths) {
    if (!verifiedPaths.has(path) && !newLine.includes('[SYSTEM-CHECK: not read this session]')) {
      newLine += ' [SYSTEM-CHECK: not read this session]';
    }
  }
  return newLine;
}

/** Process a single line for failure-pattern matches: label if verified. */
function processFailureMatches(line: string, verifiedPaths: Set<string>): string {
  if (!FAILURE_KEYWORDS.test(line)) return line;
  let newLine = line;
  const paths = extractPaths(line);
  for (const path of paths) {
    if (verifiedPaths.has(path) && !newLine.includes('[SYSTEM-CHECK: read OK]')) {
      newLine += ' [SYSTEM-CHECK: read OK]';
    }
  }
  return newLine;
}

/** SA4E-445 P18 (JJ16) — add system-check labels to report scope descriptions. */
export function addSystemChecks(text: string, workspaceRoot: string, sessionId?: string): string {
  if (!sessionId) return text;
  const verifiedPaths = getVerifiedPaths(sessionId, workspaceRoot);

  const lines = text.split('\n');
  const out: string[] = [];

  for (const line of lines) {
    let newLine = processReadMatches(line, verifiedPaths);
    newLine = processFailureMatches(newLine, verifiedPaths);
    out.push(newLine);
  }

  return out.join('\n');
}