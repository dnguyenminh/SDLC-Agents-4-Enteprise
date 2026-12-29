/**
 * EBV — Evidence Ledger (system-owned, per-session).
 *
 * Records every read/grep/find the worker actually performed so the model
 * never has to trust its own (compacted) memory: the ledger is the single
 * source of truth for "what was really read". The model cannot write it.
 *
 * File: {workspaceRoot}/.pi/sessions/{sessionId}/evidence-ledger.json
 *
 * SA4E-445 PHẦN 11 (EE10): the schemas live in `models/evidence-ledger.ts`.
 * SA4E-445 PHẦN 12 (FF2/FF3): the ENTRY builder lives in
 * `evidence-ledger-entry.ts` — this file grew past the 200-line standard in
 * this phase, so the store and the entry builder were split.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { randomBytes } from 'node:crypto';
import { sha1 } from './evidence-ledger-hash.js';
import { buildEntry, normalizeArgs } from './evidence-ledger-entry.js';
import {
  CursorStateSchema, FindingStateSchema, LedgerEntrySchema, LedgerFileSchema,
  type CursorState, type FindingState, type LedgerEntry, type LedgerFile,
} from './models/evidence-ledger.js';
import type { ToolLiveEvent } from '../pi-event-mapper.js';

// SA4E-445 PHẦN 11 (EE10): the schemas live in `models/evidence-ledger.ts` —
// this file is NEW in this effort and must stay inside the 200-line standard.
export type { CursorState, FindingState, LedgerEntry, LedgerFile };

const TOOL_SET = new Set<LedgerEntry['tool']>(['read', 'read_code_block', 'grep', 'find', 'code_search', 'ls']);

/** A fresh, empty ledger for a session. */
export function emptyLedger(sessionId: string, workspaceRoot: string): LedgerFile {
  return { version: 1, sessionId, workspaceRoot, updatedAt: new Date().toISOString(), entries: [], cursor: { findings: [], activeId: null } };
}

/** Absolute path of a session's ledger file. */
export function ledgerPath(sessionId: string, workspaceRoot: string): string {
  return path.join(workspaceRoot, '.code-intel', 'sessions', sessionId, 'evidence-ledger.json');
}

/** Load a ledger (versioned); missing/corrupt → empty ledger (logged). */
export function loadLedger(sessionId: string, workspaceRoot: string): LedgerFile {
  if (!sessionId || !workspaceRoot) return emptyLedger(sessionId, workspaceRoot);
  const file = ledgerPath(sessionId, workspaceRoot);
  if (!fs.existsSync(file)) return emptyLedger(sessionId, workspaceRoot);
  try {
    const parsed = LedgerFileSchema.safeParse(JSON.parse(fs.readFileSync(file, 'utf8')));
    if (parsed.success) return parsed.data;
  } catch { /* fall through to empty */ }
  return emptyLedger(sessionId, workspaceRoot);
}

/** The Windows error codes of a TRANSIENT rename failure (a file lock). */
const TRANSIENT_RENAME_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);

/** The number of rename attempts before the direct-write fallback. */
const MAX_RENAME_ATTEMPTS = 5;

/**
 * SA4E-445 vòng 6 (P0-3) — the UNIQUE temp file name of ONE save.
 *
 * The old name was `{target}.tmp` — SHARED by every writer of the ledger
 * (the coordinator + N workers + the peer dispatcher): two concurrent saves
 * wrote the SAME temp file ⇒ the rename moved a HALF-WRITTEN file onto the
 * target (or the second rename failed with `EPERM`/`EBUSY` on Windows) ⇒ the
 * ledger was LOST. The name now carries the pid + the timestamp + 4 random
 * bytes ⇒ it is unique per write, per process.
 */
function uniqueTmpPath(target: string): string {
  return `${target}.${process.pid}.${Date.now()}.${randomBytes(4).toString('hex')}.tmp`;
}

/** True when the rename failure is transient (a Windows file lock). */
function isTransientRenameError(err: unknown): boolean {
  const code = (err as { code?: string } | null | undefined)?.code;
  return typeof code === 'string' && TRANSIENT_RENAME_CODES.has(code);
}

/**
 * A short SYNCHRONOUS backoff (the save is sync — an async timer is NOT an
 * option here). `Atomics.wait` parks the thread for a few milliseconds.
 */
function syncBackoff(attempt: number): void {
  const ms = Math.min(5 * (attempt + 1), 25);
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Rename the temp file onto the target (retry on a Windows file lock).
 *
 * SA4E-445 vòng 6 (P0-3): `fs.renameSync` fails with `EPERM` / `EBUSY` /
 * `EACCES` when another process holds the file ⇒ the rename is retried (max
 * 5 attempts, short SYNCHRONOUS backoff). The LAST resort is a direct write
 * of the target (same content — the write is not atomic but the ledger is
 * never LOST).
 */
function renameWithRetry(tmp: string, target: string, payload: string): void {
  for (let attempt = 0; attempt < MAX_RENAME_ATTEMPTS; attempt++) {
    try {
      fs.renameSync(tmp, target);
      return;
    } catch (err) {
      if (!isTransientRenameError(err) || attempt === MAX_RENAME_ATTEMPTS - 1) break;
      syncBackoff(attempt);
    }
  }
  fs.writeFileSync(target, payload, 'utf8');
}

/** Remove the temp file (best-effort — never throws). */
function removeTmp(tmp: string): void {
  try {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
  } catch { /* best-effort cleanup */ }
}

/**
 * Persist a ledger (atomic: a UNIQUE tmp + a retried rename).
 *
 * SA4E-445 vòng 6 (P0-3): the temp name is unique per write and the rename
 * is retried on the Windows lock codes; the temp file is ALWAYS removed.
 */
export function saveLedger(file: LedgerFile): void {
  if (!file.sessionId || !file.workspaceRoot) return;
  const target = ledgerPath(file.sessionId, file.workspaceRoot);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const payload = JSON.stringify(file);
  const tmp = uniqueTmpPath(target);
  try {
    fs.writeFileSync(tmp, payload, 'utf8');
    renameWithRetry(tmp, target, payload);
  } finally {
    removeTmp(tmp);
  }
}

/** Stable id for a (tool,args) pair — the ledger's idempotency key. */
export function toolEntryId(tool: string, args: unknown): string {
  return sha1(tool + JSON.stringify(normalizeArgs(args)));
}

/**
 * Record one finished tool result into the ledger (idempotent by id).
 * @param file - The ledger file to update
 * @param event - The tool end event
 * @param workspaceRoot - The workspace root path
 * @param isErrorOverride - Optional override for the isError flag (for JJ6: failed reads)
 * @returns the new entry, or null when ignored (not a tracked tool / duplicate).
 */
export function recordToolResult(
  file: LedgerFile, event: ToolLiveEvent, workspaceRoot: string, isErrorOverride?: boolean,
): LedgerEntry | null {
  if (event.phase !== 'end') return null;
  const tool = event.name as LedgerEntry['tool'];
  if (!TOOL_SET.has(tool)) return null;
  const args = normalizeArgs(event.args);
  const id = toolEntryId(tool, args);
  // SA4E-445 JJ6: Check for duplicate before adding new entry
  if (file.entries.some((e) => e.id === id)) return null;
  // Build entry with isError flag (from event or override)
  const entry = buildEntry(id, tool, args, event, workspaceRoot);
  // Apply isError override for failed reads (ENOENT/OUT_OF_SCOPE)
  if (isErrorOverride !== undefined) {
    (entry as Record<string, unknown>).isError = isErrorOverride;
  }
  file.entries.push(entry);
  file.updatedAt = new Date().toISOString();
  return entry;
}

/** Compact ledger table for the prompt (active finding's entries first, then latest). */
export function renderLedger(file: LedgerFile, maxRows = 20): string {
  if (file.entries.length === 0) return '[LEDGER empty — no file/symbol read yet]';
  const active = file.cursor.activeId;
  const rows = [...file.entries].sort((a, b) => {
    const af = a.findingId === active && active ? 0 : 1;
    const bf = b.findingId === active && active ? 0 : 1;
    return af - bf;
  }).slice(-maxRows);
  const lines = rows.map((e) => {
    const where = e.file ? `${e.file}${e.lineEnd ? `:${e.lineStart}-${e.lineEnd}` : ''}` : (e.symbols.join(',') || e.kind);
    return `- [${e.found ? 'OK' : 'EMPTY'}] ${e.tool} ${where}`;
  });
  return `[LEDGER — ${file.entries.length} entries]\n${lines.join('\n')}`;
}
