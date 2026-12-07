/** SA4E-445 JJ31/Q3 — downgrade blocks citing unread files and add system-check labels.
 *  For each block that cites a file not in the ledger:
 *    - downgrade the block using downgradeBlock + add missing-file note
 *    - add `[SYSTEM-CHECK: not read this session]` label to the citation line
 *  Idempotent: already-noted lines are not double-noted.
 *  Returns the number of blocks downgraded and the list of unread file paths.
 */
import { blockEnd, downgradeBlock, ALREADY_NOTED_RE } from '../report-block-downgrade.js';
import { extractCitedFiles } from './report-citation-parse.js';
import { citedFilesNotInLedger } from './report-citation-parse.js';

const NOTE = ' [SYSTEM-CHECK: not read this session]';
const ALREADY_NOTED_LOWER = '[system-check: not read this session]';

/** Escape a file path for use inside a RegExp. */
function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * The cited path WITH its optional `:line` / `:line-end` suffix.
 *
 * SA4E-445 KK3: the note used to be inserted right after the bare path, so
 * `ExprOperators.ts:71` became `ExprOperators.ts [SYSTEM-CHECK: …]:71` — the
 * `file:line` token was destroyed and every downstream verify looked at the
 * WRONG file. The token regex therefore spans the line suffix too.
 */
function citationToken(u: string): RegExp {
  const p = escapeRe(u).split('/').join('[/\\\\]');
  return new RegExp(`(^|[^\\w./\\\\-])(${p})(:\\s*\\d+(?:\\s*[-–—]\\s*\\d+)?)?`, 'i');
}

/** Attach `NOTE` AFTER the cited `file:line` token of the first not-yet-noted line. */
function annotateCitationLine(
  blockLines: readonly string[],
  out: string[],
  i: number,
  u: string,
): void {
  const token = citationToken(u);
  for (let k = 0; k < blockLines.length; k++) {
    const line = blockLines[k]!;
    if (line.toLowerCase().includes(ALREADY_NOTED_LOWER)) continue;
    if (!token.test(line)) continue;
    out[i + k] = line.replace(
      token,
      (_m: string, pre: string, path: string, lines?: string) => `${pre}${path}${lines ?? ''}${NOTE}`,
    );
    break;
  }
}

/** Record each unread citation and annotate its line in the block. */
function processUnreadCitations(
  lines: readonly string[],
  out: string[],
  i: number,
  blockLines: readonly string[],
  citedUnread: string[],
  unread: string[],
): void {
  for (const u of citedUnread) {
    unread.push(u);
    annotateCitationLine(blockLines, out, i, u);
  }
}

/** Downgrade blocks citing unread files and add system-check labels. */
export function downgradeUnreadCitations(
  lines: readonly string[],
  out: string[],
  root: string,
  ledgerEntries: Array<{ file: string; found: boolean }>,
  alreadyNotedRE: RegExp,
): { downgraded: number; unread: string[] } {
  let downgraded = 0;
  const unread: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const end = blockEnd(lines, i);
    const blockLines = lines.slice(i, end + 1);
    const blockText = blockLines.join('\n');
    if (alreadyNotedRE.test(blockText)) continue;
    const cited = extractCitedFiles(blockText);
    const { unread: citedUnread } = citedFilesNotInLedger(cited, ledgerEntries);
    if (citedUnread.length > 0) {
      processUnreadCitations(lines, out, i, blockLines, citedUnread, unread);
      downgraded += downgradeBlock(out, i, end, 'citing unread file(s)');
      i = end;
      downgraded++;
    }
  }
  return { downgraded, unread };
}

const GAP_NOTE = ' [GAP — no files read this session]';

/** Append the GAP marker to the last line (or replace it if already noted). */
function appendGapMarker(out: string[]): void {
  const lastIdx = out.length - 1;
  if (lastIdx < 0) return;
  if (out[lastIdx] && !out[lastIdx]!.includes('[GAP')) {
    out[lastIdx] = out[lastIdx]! + GAP_NOTE;
  } else if (lastIdx >= 0) {
    out[lastIdx] = GAP_NOTE.trim();
  }
}

/** Add [SYSTEM-CHECK: not read this session] to each unread citation still unmarked. */
function markUnreadCitations(out: string[], unread: string[]): void {
  const lower = out.join('\n').toLowerCase();
  for (const u of unread) {
    if (!lower.includes(u.toLowerCase()) || lower.includes(ALREADY_NOTED_LOWER)) continue;
    for (let i = 0; i < out.length; i++) {
      if (out[i] && out[i]!.toLowerCase().includes(u.toLowerCase())) {
        out[i] = out[i]! + NOTE;
        break;
      }
    }
  }
}

/** Check report-cited files against the evidence ledger; downgrade + label as needed. */
export function reportFilesNotInLedger(
  text: string,
  ledgerEntries: Array<{ file: string; found: boolean }>,
  workspaceRoot: string,
): { sanitized: string; downgraded: number; unread: string[] } {
  const lines = text.split('\n');
  const out = [...lines];
  let downgraded = 0;
  const unread: string[] = [];

  const result = downgradeUnreadCitations(lines, out, workspaceRoot, ledgerEntries, ALREADY_NOTED_RE);
  downgraded = result.downgraded;
  unread.push(...result.unread);

  const findings0RE = /FINDINGS:\s*0/i;
  if (findings0RE.test(text) && !ledgerEntries.some((e) => e.found)) {
    appendGapMarker(out);
    markUnreadCitations(out, unread);
    downgraded++;
  }

  const finalText = downgraded > 0 ? out.join('\n') : text;
  return { sanitized: finalText, downgraded, unread };
}
