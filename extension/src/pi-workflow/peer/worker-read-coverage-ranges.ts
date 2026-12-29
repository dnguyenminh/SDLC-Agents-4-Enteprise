/**
 * SA4E-445 P5 — range helpers for verified read coverage.
 * Extracted from worker-read-coverage.ts to keep functions ≤20 lines.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { LedgerEntry } from './evidence-ledger';
import { mergeRanges, clampRanges, fileLineCount, coveredRangesByFile } from './worker-read-coverage.js';

/** Load the evidence ledger for a session. */
export function loadLedger(sessionId: string, workspaceRoot: string): { entries: readonly LedgerEntry[]; workspaceRoot: string } {
  if (!sessionId || !workspaceRoot) return { entries: [], workspaceRoot };
  const ledgerPath = path.join(workspaceRoot, '.code-intel', 'sessions', sessionId, 'evidence-ledger.json');
  try {
    const raw = fs.readFileSync(ledgerPath, 'utf8');
    const data = JSON.parse(raw);
    return { entries: data.entries ?? [], workspaceRoot };
  } catch {
    return { entries: [], workspaceRoot };
  }
}

/** Build set of files with found===true that exist on disk. */
export function existingFilesWithFoundTrue(entries: readonly LedgerEntry[], workspaceRoot: string): Set<string> {
  const out = new Set<string>();
  for (const e of entries) {
    if (e.kind === 'file-read' && e.found === true && e.file) {
      try {
        if (fs.existsSync(path.resolve(workspaceRoot, e.file))) out.add(e.file);
      } catch {}
    }
  }
  return out;
}

/** Build ReadFileRange for a single file from ledger ranges. Returns null if file is empty (0 lines). */
export function buildReadFileRange(
  ledgerPath: string,
  ranges: readonly { start: number; end: number }[],
  workspaceRoot: string,
): { path: string; ranges: { start: number; end: number }[]; totalLines: number } | null {
  const actualTotalLines = fileLineCount(workspaceRoot, ledgerPath);
  if (actualTotalLines === 0) return null;
  const clampedRanges = clampRanges(ranges, actualTotalLines);
  return { path: ledgerPath, ranges: clampedRanges, totalLines: actualTotalLines };
}