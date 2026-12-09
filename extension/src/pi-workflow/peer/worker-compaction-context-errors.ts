/**
 * SA4E-445 Vòng 6.2.2 (HM6) — the TOOL ERRORS of the ledger (requirement C).
 *
 * THE DEFECT (measured by the SM on the live run): the `Important Context`
 * section was `(none yet)` in 67 % of the real blocks — the worker had
 * NOTHING to show there, because the section only ever carried the
 * host-verified findings (which the worker had not submitted yet) and the
 * digest (which the LLM had not answered yet).
 *
 * WHAT WAS MISSING: the evidence ledger KNOWS that a read failed, that a
 * search found nothing, that a tool errored. That is real, host-owned
 * information — the exact kind of fact a next turn must not lose.
 *
 * THE SOURCE: `loadLedger` (the single reader of
 * `.pi/sessions/<id>/evidence-ledger.json` — never a second reader).
 *
 * THE LIMITS (the section has a budget): at most 5 lines, at most 400 chars
 * together, at most 160 chars per line, cut at an ITEM boundary (never in
 * the middle of a word) and deduped by `tool|file|lineStart`.
 */
import { loadLedger } from './worker-read-coverage-ranges.js';
import type { LedgerEntry } from './models/evidence-ledger.js';

/** The maximum number of error lines the block carries. */
const MAX_ERROR_LINES = 5;
/** The maximum number of chars the error lines occupy together. */
const MAX_TOTAL_CHARS = 400;
/** The maximum number of chars of ONE error line. */
const MAX_LINE_CHARS = 160;
/** The maximum number of chars of the detail of ONE error line. */
const MAX_DETAIL_CHARS = 80;

/**
 * True when the entry records a FAILED tool call.
 *
 * Three shapes count as a failure:
 *   - the host marked the call as an error (`isError`);
 *   - a file read found NOTHING (`kind === 'file-read' && found === false`);
 *   - a symbol search found NOTHING (`kind === 'symbol-search' && found === false`).
 */
export function isErrorEntry(entry: LedgerEntry): boolean {
  if (entry.isError === true) return true;
  if (entry.found !== false) return false;
  return entry.kind === 'file-read' || entry.kind === 'symbol-search';
}

/** Cut a text at an ITEM boundary (never in the middle of a word). */
function cutAtBoundary(text: string, max: number): string {
  if (text.length <= max) return text;
  const slice = text.slice(0, max);
  const marks = [' ', ',', ';', ':', '.', ')', ']'];
  let at = -1;
  for (const mark of marks) at = Math.max(at, slice.lastIndexOf(mark));
  return at > 20 ? slice.slice(0, at) : slice;
}

/** The detail of the failure (the tool result, cut at an item boundary). */
function detailOf(entry: LedgerEntry): string {
  const raw = (entry.result ?? '').trim().split(/\r?\n/)[0] ?? '';
  if (!raw) return entry.found === false ? 'file not found' : 'tool call failed';
  return cutAtBoundary(raw, MAX_DETAIL_CHARS);
}

/** The ONE line that describes a failed tool call. */
export function describeError(entry: LedgerEntry): string {
  const where = entry.file ?? entry.symbols?.[0] ?? '(the searched symbols)';
  if (entry.kind === 'symbol-search') return `grep_search found no match in ${where}`;
  const range = entry.lineStart ? `:${entry.lineStart}-${entry.lineEnd ?? entry.lineStart}` : '';
  return `${entry.tool}(${where}${range}) failed — ${detailOf(entry)}`;
}

/**
 * The failed tool calls of the session — the source of the `Important Context`.
 *
 * @param sessionId - The session of the worker.
 * @param workspaceRoot - The workspace root (the ledger lives inside it).
 * @returns At most 5 lines, at most 400 chars together (deduped).
 */
export function ledgerErrorLines(sessionId: string, workspaceRoot: string): string[] {
  const { entries } = loadLedger(sessionId, workspaceRoot);
  const out: string[] = [];
  const seen = new Set<string>();
  let total = 0;
  for (const entry of entries ?? []) {
    if (!entry || !isErrorEntry(entry)) continue;
    const key = `${entry.tool}|${entry.file ?? ''}|${entry.lineStart ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const line = cutAtBoundary(describeError(entry), MAX_LINE_CHARS);
    if (total + line.length > MAX_TOTAL_CHARS) break;
    out.push(line);
    total += line.length;
    if (out.length >= MAX_ERROR_LINES) break;
  }
  return out;
}

/**
 * The EVIDENCE GAPS of the session — the reads that found nothing.
 *
 * They are the INPUT of the digest prompt (the model must know what the
 * worker could NOT read), not the content of the block.
 */
export function ledgerEvidenceGaps(sessionId: string, workspaceRoot: string): string[] {
  const { entries } = loadLedger(sessionId, workspaceRoot);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const entry of entries ?? []) {
    if (!entry || entry.found !== false) continue;
    const where = entry.file ?? entry.symbols?.[0] ?? '(the searched symbols)';
    const key = `${entry.tool}|${where}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cutAtBoundary(`${entry.kind}: ${where} — nothing was found`, MAX_LINE_CHARS));
    if (out.length >= MAX_ERROR_LINES) break;
  }
  return out;
}
