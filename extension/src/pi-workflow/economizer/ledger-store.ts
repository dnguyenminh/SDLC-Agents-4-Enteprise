/**
 * Ledger persistence (SA4E-445 B0).
 *
 * The cost ledger is append-only JSONL per workspace: one line per model call.
 * JSONL is chosen over a single JSON document because the ledger is written
 * from inside a live request path — an append can never corrupt earlier rows,
 * and a reader can stream it without loading the whole file.
 *
 * The summary file is written atomically (temp file + rename) so a crash never
 * leaves a half-written document behind, mirroring TokenEconomizer's
 * `write_json_atomic`.
 */
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { logger } from '../../logger.js';
import { WORKSPACE_DIRS } from '../../config/harness-constants.js';
import type { LedgerRecord, LedgerTotals } from './models.js';

/** A unique suffix for the atomic-write temp file (concurrent writers). */
function randomSuffix(): string {
  return crypto.randomBytes(6).toString('hex');
}

/** Directory (under the workspace) holding the economizer state. */
export const ECONOMIZER_STATE_DIR = path.join(WORKSPACE_DIRS.codeIntel, 'economizer');

/** Absolute path of the JSONL ledger for a workspace. */
export function ledgerPath(workspaceRoot: string): string {
  return path.join(workspaceRoot, ECONOMIZER_STATE_DIR, 'cost-ledger.jsonl');
}

/** Absolute path of the summary file for a workspace. */
export function summaryPath(workspaceRoot: string): string {
  return path.join(workspaceRoot, ECONOMIZER_STATE_DIR, 'cost-summary.json');
}

/** Appends one record to the JSONL ledger. Never throws (telemetry must not break a turn). */
export function appendLedgerRecord(workspaceRoot: string, record: LedgerRecord): void {
  const file = ledgerPath(workspaceRoot);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, `${JSON.stringify(record)}\n`, 'utf8');
  } catch (err) {
    logger.warn('ECONOMIZER_LEDGER_APPEND_FAILED', { error: err instanceof Error ? err.message : String(err) });
  }
}

/**
 * Reads every ledger row. A missing file is an empty ledger, not an error.
 *
 * SA4E-445 PHẦN 17 (P1-1): a TORN line (a crash in the middle of an append)
 * must not void the WHOLE ledger. The old code parsed every line inside ONE
 * `try/catch`, so a single corrupt line made `readLedgerRecords` return `[]`
 * — and `flush()` then wrote `cost-summary.json` with all-zero totals, wiping
 * the real aggregate (thousands of rows) from the summary. Every line is
 * parsed on its own now; only the broken line is skipped.
 */
export function readLedgerRecords(workspaceRoot: string): LedgerRecord[] {
  const file = ledgerPath(workspaceRoot);
  try {
    if (!fs.existsSync(file)) return [];
    const rows: LedgerRecord[] = [];
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      if (line.trim().length === 0) continue;
      try {
        const row = JSON.parse(line) as LedgerRecord;
        if (row && typeof row === 'object') rows.push(row);
      } catch {
        // A torn line is skipped — the other rows are still valid.
        logger.warn('ECONOMIZER_LEDGER_ROW_SKIPPED', { file });
      }
    }
    return rows;
  } catch (err) {
    logger.warn('ECONOMIZER_LEDGER_READ_FAILED', { error: err instanceof Error ? err.message : String(err) });
    return [];
  }
}

/**
 * The UNIQUE temp path of ONE atomic summary write.
 *
 * SA4E-445 PHẦN 17 (P1-1): 15 workers flush concurrently for the same
 * workspace; a shared `cost-summary.json.tmp` made them overwrite (and
 * rename) each other's temp file (EBUSY / ENOENT on Windows).
 */
export function ledgerSummaryTempPath(file: string): string {
  return `${file}.${process.pid}.${randomSuffix()}.tmp`;
}

/**
 * Writes the summary atomically (temp file + rename).
 *
 * SA4E-445 PHẦN 17 (P1-1): the temp file name is UNIQUE per writer — 15
 * workers flush concurrently for the same workspace and a shared
 * `cost-summary.json.tmp` made them overwrite (and rename) each other's
 * temp file (EBUSY / ENOENT on Windows).
 */
export function writeLedgerSummary(workspaceRoot: string, totals: LedgerTotals): void {
  const file = summaryPath(workspaceRoot);
  const tmp = ledgerSummaryTempPath(file);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(totals, null, 2), 'utf8');
    fs.renameSync(tmp, file);
  } catch (err) {
    logger.warn('ECONOMIZER_LEDGER_SUMMARY_FAILED', { error: err instanceof Error ? err.message : String(err) });
    try { fs.rmSync(tmp, { force: true }); } catch { /* best effort */ }
  }
}

/** Reads the persisted summary, or undefined when none was written yet. */
export function readLedgerSummary(workspaceRoot: string): LedgerTotals | undefined {
  try {
    const file = summaryPath(workspaceRoot);
    if (!fs.existsSync(file)) return undefined;
    return JSON.parse(fs.readFileSync(file, 'utf8')) as LedgerTotals;
  } catch {
    return undefined;
  }
}
