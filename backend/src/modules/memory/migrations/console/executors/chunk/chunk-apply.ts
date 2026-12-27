/**
 * SA4E-460 / SA4E-479 — the controlled apply of chunk version 010 / 020 (moved from
 * scripts/kb-chunk-store/lib/kb-chunk-apply.mjs). DDL and ledger row in ONE transaction;
 * forward-only. A failed statement rolls the whole version back (ZERO writes).
 */
import { buildVersionedLedgerRow, type ChunkSchemaLedgerRow } from '../../../chunk/ChunkSchemaLedger.js';
import { VERSION_10, VERSION_10_NAME } from '../../../chunk/cli-target-version.js';
import type { PgQueryClient } from '../../models/ExecutorContract.js';
import { ChunkMigrationFailure, RefusalError } from './chunk-errors.js';

const LEDGER_INSERT = `INSERT INTO kb_schema_ledger
  (version, name, applied_at, applied_by, backup_ref, statement_count, checksum)
  VALUES ($1, $2, $3, $4, $5, $6, $7)
  ON CONFLICT (version) DO NOTHING`;

/** Options of one controlled apply. */
export interface ChunkApplyOptions {
  readonly statements: readonly string[];
  readonly appliedBy: string;
  readonly backupRef: string;
  readonly appliedAt?: string;
  readonly version?: number;
  readonly name?: string;
}

/** Apply the version: one transaction for the DDL and the ledger row. */
export async function applyChunkSchema(client: PgQueryClient, options: ChunkApplyOptions): Promise<ChunkSchemaLedgerRow> {
  const { statements, appliedBy, backupRef, appliedAt, version = VERSION_10, name = VERSION_10_NAME } = options;
  const ledger = buildVersionedLedgerRow({ appliedBy, backupRef, statements: [...statements], appliedAt }, version, name);
  await client.query('BEGIN');
  await runStatementsOrRollback(client, statements);
  await writeLedgerOrRollback(client, ledger);
  await client.query('COMMIT');
  return ledger;
}

/** Roll back, logging (never masking) a failing ROLLBACK. */
async function rollback(client: PgQueryClient): Promise<void> {
  await client.query('ROLLBACK').catch((e: unknown) => console.error('[cleanup] ' + ((e as Error)?.message ?? e)));
}

/** Execute the ordered statements; a failure rolls the whole version back. */
async function runStatementsOrRollback(client: PgQueryClient, statements: readonly string[]): Promise<void> {
  try {
    for (const statement of statements) await client.query(statement);
  } catch (err) {
    await rollback(client);
    throw new ChunkMigrationFailure('KB_CHUNK_APPLY_FAILED',
      `the controlled apply failed and was rolled back: ${(err as Error)?.message ?? err}`);
  }
}

/** Write the ledger row; a failure rolls the whole version back. */
async function writeLedgerOrRollback(client: PgQueryClient, ledger: ChunkSchemaLedgerRow): Promise<void> {
  try {
    await client.query(LEDGER_INSERT, [
      ledger.version, ledger.name, ledger.applied_at, ledger.applied_by,
      ledger.backup_ref, ledger.statement_count, ledger.checksum,
    ]);
  } catch (err) {
    await rollback(client);
    throw new RefusalError('KB_CHUNK_LEDGER_WRITE_FAILED',
      `the ledger row could not be written — the transaction was rolled back: ${(err as Error)?.message ?? err}`);
  }
}
