/**
 * SA4E-445 — Helper for building ledger entries (extracted from evidence-ledger-entry.ts).
 * Keeps buildEntry ≤20 lines by delegating tool-specific logic here.
 */
import { contentHashForRead } from './evidence-ledger-hash.js';
import { canonicalPath } from './worker-path-key.js';
/**
 * SA4E-445 FIX — the line range the worker REALLY received.
 *
 * ONE source of truth: `effectiveLedgerRange` lives in
 * `evidence-ledger-entry.ts` (the public API of the ledger entry) — this
 * module USES it, so the ledger can never clamp a range one way here and
 * another way there (JJ24).
 */
import { effectiveLedgerRange } from './evidence-ledger-entry.js';
import type { LedgerEntry } from './models/evidence-ledger.js';
import type { ToolLiveEvent } from '../pi-event-mapper.js';

/** A simple symbol name (the only search result the ledger keeps). */
const SIMPLE_SYMBOL = /^[A-Za-z_$][\w$.]{2,}$/;

/** Empty grep/find/code_search result (no matches / not found). */
function isEmptyResult(result: unknown): boolean {
  const t = String(result ?? '').trim().toLowerCase();
  return t.length === 0 || /no matches found|no files found|no results found|nothing found|0 matches/.test(t);
}

/** The symbol a search targets (its pattern/query) when it is a simple identifier. */
function searchSymbols(args: Record<string, unknown>): string[] {
  const raw = String(args.pattern ?? args.query ?? '');
  return SIMPLE_SYMBOL.test(raw) ? [raw] : [];
}

/** The file path AS THE TOOL RECEIVED IT (the original case). */
function rawFilePath(raw: unknown): string {
  if (!raw || typeof raw !== 'object') return '';
  const a = raw as Record<string, unknown>;
  const value = a.file_path ?? a.path;
  return typeof value === 'string' ? canonicalPath(value) : '';
}

/** Extract file path and requested range from args. */
function extractFileReadParams(args: Record<string, unknown>, event: ToolLiveEvent) {
  const eventArgs = event.args ?? {};
  const file = rawFilePath(eventArgs) || String(args.file_path ?? args.path ?? '');
  const requestedStart = Number(args.start_line ?? 1);
  const requestedEnd = Number(args.end_line ?? 0);
  return { file, requestedStart, requestedEnd };
}

/** Build the base entry object shared by all file-read entries. */
function buildBaseFileReadEntry(
  id: string,
  tool: LedgerEntry['tool'],
  args: Record<string, unknown>,
  file: string,
  lineStart: number,
  lineEnd: number,
  resultText: string,
  at: string,
  found: boolean,
): LedgerEntry {
  return {
    id,
    tool,
    kind: 'file-read',
    args,
    file,
    lineStart,
    lineEnd,
    symbols: [],
    found,
    result: resultText,
    at,
  };
}

/** Build a file-read ledger entry for a failed read. */
function buildFailedFileReadEntry(
  id: string,
  tool: LedgerEntry['tool'],
  args: Record<string, unknown>,
  file: string,
  requestedStart: number,
  requestedEnd: number,
  resultText: string,
): LedgerEntry {
  const at = new Date().toISOString();
  return buildBaseFileReadEntry(id, tool, args, file, requestedStart, requestedEnd, resultText, at, false);
}

/**
 * SA4E-445 JJ24 — a read that is entirely PAST the end of the file.
 *
 * The tool returned NOTHING (there is no line 65 in a 64-line file), so the
 * entry holds NO line range: `lineStart` stays past EOF and `lineEnd` is 0,
 * which every coverage consumer drops (`start > lines.length`). `found` is
 * false and there is NO content hash — the worker holds no line of that file,
 * so the coverage map and the compaction summary must not claim it.
 */
function buildVoidFileReadEntry(
  id: string,
  tool: LedgerEntry['tool'],
  args: Record<string, unknown>,
  file: string,
  requestedStart: number,
  resultText: string,
  at: string,
): LedgerEntry {
  return buildBaseFileReadEntry(id, tool, args, file, requestedStart, 0, resultText, at, false);
}

/** Build a file-read ledger entry for a successful read. */
function buildSuccessfulFileReadEntry(
  id: string,
  tool: LedgerEntry['tool'],
  args: Record<string, unknown>,
  file: string,
  requestedStart: number,
  requestedEnd: number,
  workspaceRoot: string,
  resultText: string,
  event: ToolLiveEvent,
  isError: boolean,
): LedgerEntry {
  const at = new Date().toISOString();
  const range = effectiveLedgerRange(file, requestedStart, requestedEnd, workspaceRoot);
  if (!range) return buildVoidFileReadEntry(id, tool, args, file, requestedStart, resultText, at);
  const contentHash = contentHashForRead(workspaceRoot, file, range, event.result);
  return {
    ...buildBaseFileReadEntry(id, tool, args, file, range.start, range.end, resultText, at, true),
    isError,
    ...(contentHash ? { contentHash } : {}),
  };
}

/** Build a file-read ledger entry. */
export function buildFileReadEntry(
  id: string,
  tool: LedgerEntry['tool'],
  args: Record<string, unknown>,
  event: ToolLiveEvent,
  workspaceRoot: string,
  isError: boolean,
  resultText: string,
): LedgerEntry {
  const { file, requestedStart, requestedEnd } = extractFileReadParams(args, event);
  if (isError) {
    return buildFailedFileReadEntry(id, tool, args, file, requestedStart, requestedEnd, resultText);
  }
  return buildSuccessfulFileReadEntry(
    id, tool, args, file, requestedStart, requestedEnd, workspaceRoot, resultText, event, isError,
  );
}

/** Build an ls ledger entry. */
export function buildLsEntry(
  id: string,
  tool: LedgerEntry['tool'],
  args: Record<string, unknown>,
  event: ToolLiveEvent,
  isError: boolean,
  resultText: string,
): LedgerEntry {
  const at = new Date().toISOString();
  return { id, tool, kind: 'file-list', args, symbols: [], found: true, result: resultText, isError, at };
}

/** Build a symbol-search ledger entry. */
export function buildSymbolSearchEntry(
  id: string,
  tool: LedgerEntry['tool'],
  args: Record<string, unknown>,
  event: ToolLiveEvent,
  isError: boolean,
  resultText: string,
): LedgerEntry {
  const at = new Date().toISOString();
  const found = !isEmptyResult(event.result);
  return { id, tool, kind: 'symbol-search', args, symbols: found ? searchSymbols(args) : [], found, result: resultText, isError, at };
}