/**
 * SA4E-445 PHẦN 12 (FF2/FF3) — the ENTRY builder of the evidence ledger.
 *
 * (Split out of `evidence-ledger.ts` — the ledger grew past the 200-line
 * standard in this phase; the store and the entry builder are two concerns.)
 *
 * WHAT THIS MODULE OWNS:
 *   - the stable form of the tool args (the idempotency key of an entry);
 *   - the path shape of a read (the canonical one);
 *   - the EFFECTIVE line range the worker really received;
 *   - the content hash of a file read (the real source on disk).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { LedgerEntry } from './models/evidence-ledger.js';
import type { ToolLiveEvent } from '../pi-event-mapper.js';
import {
  buildFileReadEntry,
  buildLsEntry,
  buildSymbolSearchEntry,
} from './evidence-ledger-entry-build.js';

/** Normalize tool args to a stable, comparable shape (path lower-cased, `./` stripped). */
export function normalizeArgs(args: unknown): Record<string, unknown> {
  const a = (args && typeof args === 'object' ? args : {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of ['path', 'file_path', 'pattern', 'query', 'start_line', 'end_line']) {
    if (a[k] === undefined) continue;
    out[k] = normalizeArgValue(k, a[k]);
  }
  return out;
}

/**
 * The stable form of ONE arg.
 *
 * SA4E-445 PHẦN 12 (FF3) — the path keys use the ONE canonical shape
 * (`worker-path-key.ts`), so `.\src\a.ts` and `src/a.ts` are the SAME read
 * (the old order — `./` before the backslashes — produced two ledger ids
 * for one file, so the coverage map held it twice).
 */
function normalizeArgValue(key: string, value: unknown): unknown {
  if (typeof value !== 'string') return value;
  if (key === 'path' || key === 'file_path') return value.replace(/\\/g, '/').toLowerCase();
  return value.replace(/^\.\//, '').replace(/\\/g, '/').toLowerCase();
}

/** The file path AS THE TOOL RECEIVED IT (the original case). */
export function rawFilePath(raw: unknown): string {
  if (!raw || typeof raw !== 'object') return '';
  const a = raw as Record<string, unknown>;
  const value = a.file_path ?? a.path;
  return typeof value === 'string' ? value : '';
}

/**
 * SA4E-445 FIX — the line range the worker REALLY received.
 *
 * `read_code_block` clamps the request to the file length SILENTLY, so the
 * REQUESTED range is not what the worker holds: asking for 1-70 of a 25-line
 * file yields lines 1-25. The ledger is the coverage source of truth, so it
 * must store the EFFECTIVE range — otherwise the coverage map claims lines
 * that do not exist and the guard reports a bogus "already in your context".
 *
 * SA4E-445 PHẦN 12 (FF2) — THE FULL-FILE READ:
 *   a `read` without an `end_line` covers the WHOLE file (`end = 0`), so the
 *   ledger stored `lineEnd: 0` and EVERY consumer read that as an EMPTY
 *   range (`line >= 1 && line <= 0` is never true): the coverage map dropped
 *   the file and the conclusion grounding rejected every citation into a
 *   file that WAS really read. `end <= 0` now resolves to the last line of
 *   the file — the same rule as the content hash.
 *
 * SA4E-445 JJ24 — THE READ THAT IS PAST THE END:
 *   a request that starts AFTER the last line of the file (65-82 of a
 *   64-line file) returns NOTHING — there is no line 65 to hold. There is
 *   then NO effective range at all, so the function answers `undefined`
 *   instead of a range that reaches past the end of the file. The ledger
 *   entry of such a read keeps NO line range, so the coverage map and the
 *   compaction summary can never claim lines that do not exist (the old
 *   `1-82 (64 lines)`).
 *
 * @returns the effective range (the requested one when it cannot be clamped),
 *          or `undefined` when the request is entirely past the end of the file.
 */
export function effectiveLedgerRange(
  file: string, start: number, end: number, workspaceRoot: string,
): { start: number; end: number } | undefined {
  if (!file || !workspaceRoot) return { start, end };
  if (end > 0 && end < start) return { start, end };
  try {
    const raw = fs.readFileSync(path.resolve(workspaceRoot, file), 'utf8');
    const lines = raw.split('\n');
    if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
    // JJ24: the request starts past the end of the file ⇒ NOTHING was read.
    if (start > lines.length) return undefined;
    return { start, end: end > 0 ? Math.min(end, lines.length) : lines.length };
  } catch {
    return { start, end };
  }
}

/** Build one ledger entry from a finished tool event. */
export function buildEntry(
  id: string,
  tool: LedgerEntry['tool'],
  args: Record<string, unknown>,
  event: ToolLiveEvent,
  workspaceRoot: string,
): LedgerEntry {
  const isError = event.isError === true;
  const resultText = typeof event.result === 'string' ? event.result
    : (typeof event.result === 'object' && event.result ? JSON.stringify(event.result) : '');

  if (tool === 'read' || tool === 'read_code_block') {
    return buildFileReadEntry(id, tool, args, event, workspaceRoot, isError, resultText);
  }
  if (tool === 'ls') {
    return buildLsEntry(id, tool, args, event, isError, resultText);
  }
  return buildSymbolSearchEntry(id, tool, args, event, isError, resultText);
}

// Re-export helpers that other modules might need
export {
  buildFileReadEntry,
  buildLsEntry,
  buildSymbolSearchEntry,
} from './evidence-ledger-entry-build.js';