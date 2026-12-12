/**
 * EBV — empty-search handling for the repetitive guard (verify mode only).
 *
 * Instead of tripping the doom-loop breaker on 3 empty searches, an empty
 * search ADVANCES the verification cursor (the finding is UNVERIFIABLE); a
 * duplicate (already-empty) query NUDGES once, then advances. The guard never
 * trips here — the model is redirected, not killed.
 */
import { toolEntryId, type LedgerFile } from '../peer/evidence-ledger.js';
import { onDuplicateQuery, onEmptySearch } from '../peer/verification-cursor.js';

/** True when the ledger already holds an EMPTY entry for this (tool, args). */
export function isDuplicateEmpty(ledger: LedgerFile, tool: string, args: unknown): boolean {
  const id = toolEntryId(tool, args);
  return ledger.entries.some((e) => e.id === id && !e.found);
}

/**
 * Handle one empty search in EBV mode.
 * @returns true (handled) so the caller skips the legacy empty-search counter.
 */
export function handleEmptySearchEbv(ledger: LedgerFile, tool: string, args: unknown): boolean {
  const id = toolEntryId(tool, args);
  if (isDuplicateEmpty(ledger, tool, args)) onDuplicateQuery(ledger, id);
  else onEmptySearch(ledger, tool, args);
  return true;
}