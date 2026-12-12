/**
 * SA4E-445 Z3 — the SOURCE checks of one `submit_finding` payload.
 *
 * (Split out of submit-finding-tool.ts — the file reached the 200-line budget
 * once the `JJ23` anchor lock and the `N1` schema limits were added.)
 *
 * Four deterministic checks against the REAL source on disk:
 *   1. the file is inside the assigned scope, exists, and the line range is
 *      inside the file;
 *   2. the cited lines are executable code (not comment/blank);
 *   3. the quoted code really appears there AND is anchored at both ends of
 *      the cited range (`JJ23` — ±2 lines);
 *   4. the declared symbol really exists in the file.
 *
 * SA4E-445 r25 (F1): the checks are UNCHANGED — only the rejection MESSAGE
 * grew (the self-correcting hint + the REAL source of the cited range), so a
 * rejected finding can be fixed in ONE step instead of a 3-attempt doom loop.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { resolveAssignedScopeDir } from '../session-host/tool-feedback-extension.js';
import type { StructuredFindingInput } from './models/structured-finding.js';
import { checkQuoteAnchors, normalizeQuotedText } from './submit-finding-quote-range.js';
import { quoteMismatchReason } from './submit-finding-reject-hint.js';

/** A line that carries no executable code. */
const COMMENT_LINE = /^\s*(\/\/|\/\*|\*|\*\/|#)/;

/** Normalize whitespace so a quoted snippet can be compared to the source. */
export function normalize(text: string): string {
  return normalizeQuotedText(text);
}

/** True when the line is a comment or blank. */
function isCommentOrBlank(line: string): boolean {
  const trimmed = line.trim();
  return trimmed === '' || COMMENT_LINE.test(trimmed);
}

/** Check 1 — the scope, the file and the existence of the file. */
export function checkBounds(
  workspaceRoot: string,
  assignedScope: string | undefined,
  input: StructuredFindingInput,
): string | undefined {
  const scope = resolveAssignedScopeDir(workspaceRoot, assignedScope);
  const abs = path.resolve(workspaceRoot, input.file_path);
  if (scope) {
    const scopeDir = path.resolve(workspaceRoot, scope);
    if (abs !== scopeDir && !abs.startsWith(scopeDir + path.sep)) {
      return `REJECTED: ${input.file_path} is OUTSIDE your assigned scope "${scope}".`;
    }
  }
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    return `REJECTED: ${input.file_path} does not exist on disk.`;
  }
  return undefined;
}

/**
 * Check 3 — the cited lines carry code and the quote matches the source.
 *
 * SA4E-445 r25 (F1): the mismatch rejection now carries the REAL source of
 * the cited range (read from disk) + the ACTION — the model can copy a valid
 * CONTIGUOUS excerpt in ONE step instead of guessing which lines the host
 * meant (the live r24 worker died of a 3-attempt doom loop here). The
 * `JJ13` vế 2 rule still holds: no `read_code_block` demand in a rejection.
 */
export function checkQuotedCode(lines: string[], input: StructuredFindingInput): string | undefined {
  const from = input.start_line - 1;
  const to = input.end_line;
  const cited = lines.slice(from, to);
  if (cited.length === 0) return `REJECTED: ${input.file_path} has only ${lines.length} lines.`;
  if (cited.every((l) => isCommentOrBlank(l))) {
    // SA4E-445 PHẦN 18 (`JJ13` vế 2): the old hint told the model to call
    // `read_code_block` — a tool that is LOCKED on the synthesis turn that
    // re-reports (UAT `eaf38d73` L34–L38). A rejection that demands an
    // unavailable tool feeds the doom loop; the message states the FACT only.
    return `REJECTED: lines ${input.start_line}-${input.end_line} of ${input.file_path} are comments/blank, NOT executable code — cite the lines that hold the real implementation.`;
  }
  const window = lines.slice(Math.max(0, from - 2), Math.min(lines.length, to + 2)).join('\n');
  if (!normalize(window).includes(normalize(input.quoted_code))) {
    return quoteMismatchReason(lines, input);
  }
  return checkQuoteAnchors(lines, input);
}

/** Check 4 — the declared symbol really exists in the file. */
export function checkSymbol(content: string, input: StructuredFindingInput): string | undefined {
  if (!input.symbol) return undefined;
  if (!content.includes(input.symbol)) {
    return `REJECTED: symbol "${input.symbol}" does not exist in ${input.file_path}.`;
  }
  return undefined;
}
