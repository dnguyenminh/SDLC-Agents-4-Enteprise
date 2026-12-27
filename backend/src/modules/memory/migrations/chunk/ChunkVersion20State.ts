/**
 * The version-20 install state — extracted VERBATIM from
 * ChunkSchemaReconciler.ts (SA4E-461 size gate BR-18/AC7). No behavior change.
 */
import type { ChunkSchemaLedgerRow } from './ChunkSchemaLedger.js';

/** The version-20 state of the controlled migration (TDD §4.4). */
export type Version20State = 'APPLIED' | 'ABSENT' | 'MISMATCH';

/**
 * SA4E-461 Wave 2 — the pure version-20 verdict (TDD §4.4).
 *
 * ABSENT-tolerant by design: version 20 is a CONTROLLED-ONLY migration that
 * is NOT installed on every environment yet — `ABSENT` (neither the ledger
 * row nor the column) keeps the boot healthy; exactly ONE of the two is
 * drift (`MISMATCH` => KB_CHUNK_SCHEMA_MISMATCH, HTTP 503).
 */
export function buildVersion20State(
  ledger20: ChunkSchemaLedgerRow | null,
  columnPresent: boolean,
): Version20State {
  if (ledger20 && columnPresent) return 'APPLIED';
  if (!ledger20 && !columnPresent) return 'ABSENT';
  return 'MISMATCH';
}