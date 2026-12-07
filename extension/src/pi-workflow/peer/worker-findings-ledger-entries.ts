/**
 * SA4E-445 Q3 — the ledger entries ({file, found}) of ONE worker, loaded from
 * the worker's OWN evidence ledger (the ledger session key IS the worker tab
 * id — see agent-run-files.ts / delegation-round-policy.ts, which load it with
 * `loadLedger(workerTabId, workspaceRoot)`).
 *
 * The "really read" set comes from the P5 single source of truth
 * (`verifiedReadFilesWithRanges` — found===true AND the file exists on disk),
 * so a ledger row with `found: true` for a file that is gone is NOT a read.
 *
 * Returns null when the worker has NO ledger file (fail-open: no cross-check,
 * never a crash) — null keeps the `kbId === null`-style "KB outage" semantics
 * untouched: a missing ledger is not an error of the report.
 */
import * as fs from 'node:fs';
import { ledgerPath, loadLedger } from './evidence-ledger.js';
import { verifiedReadFilesWithRanges } from './worker-read-coverage.js';

/** SA4E-445 Q3: the {file, found} view of one worker's ledger, or null when absent. */
export function workerLedgerEntries(
  workerTabId: string | undefined,
  workspaceRoot: string,
): Array<{ file: string; found: boolean }> | null {
  if (!workerTabId || !workspaceRoot) return null;
  try {
    if (!fs.existsSync(ledgerPath(workerTabId, workspaceRoot))) return null;
    const read = new Set(verifiedReadFilesWithRanges(workerTabId, workspaceRoot).map((r) => r.path));
    return loadLedger(workerTabId, workspaceRoot).entries
      .filter((e) => typeof e.file === 'string' && e.file.length > 0)
      .map((e) => ({ file: e.file as string, found: read.has(e.file as string) }));
  } catch {
    return null; // fail-open: a broken ledger must never break the ingest
  }
}
