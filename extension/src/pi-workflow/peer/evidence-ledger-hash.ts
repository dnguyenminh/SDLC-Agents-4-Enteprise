/**
 * SA4E-445 PHẦN 9 — the CONTENT HASH of an evidence-ledger entry.
 *
 * THE LIVE DEFECT (UAT 2026-11-30, tab `4072cc67`):
 *   every `read_code_block` entry carried
 *   `contentHash = da39a3ee5e6b4b0d3255bfef95601890afd80709` — the sha1 of
 *   the EMPTY STRING — even though the tool returned 1.647 / 2.722 / 1.617
 *   chars of REAL source. The hash was computed from `event.result`, but the
 *   SDK delivers the result of a tool call under a shape that is NOT a
 *   string, so `String(undefined)` became `''`.
 *
 *   The consequence: the ledger could not PROVE that the worker held the
 *   content it claimed to have read (every read looked like a read of
 *   nothing), and the compaction block claimed `missing: none` on the
 *   strength of entries that carried no evidence at all.
 *
 * THE FIX (the hash is the evidence):
 *   1. the PRIMARY source is the REAL SOURCE ON DISK — the exact line range
 *      the worker read. It is independent of the event payload shape and it
 *      is the thing the worker actually saw;
 *   2. the FALLBACK is the serialized tool result (any shape);
 *   3. when neither exists, the hash is OMITTED — never the sha1 of "".
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash } from 'node:crypto';

/** The sha1 of a string (the ledger's hash format). */
export function sha1(s: string): string {
  return createHash('sha1').update(s).digest('hex');
}

/** The hash of the REAL source lines of a file range (the primary evidence). */
export function hashFileRange(
  workspaceRoot: string, file: string, range: { start: number; end: number },
): string | undefined {
  if (!file || !workspaceRoot) return undefined;
  try {
    const raw = fs.readFileSync(path.resolve(workspaceRoot, file), 'utf8');
    const lines = raw.split('\n');
    // SA4E-445 PHẦN 11 (EE7) — A FULL-FILE READ:
    //   `read` without an `end_line` covers the WHOLE file (`end = 0`), so
    //   `slice(0, 0)` was empty and the hash was ALWAYS missing for a
    //   full-file read. `end <= 0` now means "until the end of the file".
    const end = range.end > 0 ? range.end : lines.length;
    const slice = lines.slice(Math.max(range.start - 1, 0), end).join('\n');
    if (!slice.trim()) return undefined;
    return sha1(slice);
  } catch {
    return undefined;
  }
}

/** The hash of a tool result of ANY shape (the fallback evidence). */
export function hashToolResult(result: unknown): string | undefined {
  if (result === undefined || result === null) return undefined;
  let text: string;
  if (typeof result === 'string') text = result;
  else {
    try { text = JSON.stringify(result) ?? ''; } catch { text = ''; }
  }
  if (!text.trim()) return undefined;
  return sha1(text);
}

/**
 * The content hash of ONE file-read entry (the real source, else the result).
 *
 * @returns The hash, or `undefined` when there is NO evidence at all — the
 * caller then omits the field instead of writing the sha1 of the empty string.
 */
export function contentHashForRead(
  workspaceRoot: string, file: string, range: { start: number; end: number }, result: unknown,
): string | undefined {
  return hashFileRange(workspaceRoot, file, range) ?? hashToolResult(result);
}
