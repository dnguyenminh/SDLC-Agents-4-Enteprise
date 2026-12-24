/**
 * kb-chunk-apply.mjs — the controlled apply of version 010.
 *
 * SA4E-460 / C2 (TDD §4.6). The DDL of version 010 and the ledger row of
 * version 010 are written in ONE transaction: a half-applied version can
 * never be observed. The migration is FORWARD-ONLY — there is no rollback.
 */
import { buildVersionedLedgerRow } from '../../../src/modules/memory/migrations/chunk/ChunkSchemaLedger.ts';
import {
  VERSION_10, VERSION_10_NAME,
} from '../../../src/modules/memory/migrations/chunk/cli-target-version.ts';
import { ChunkMigrationFailure, RefusalError } from './kb-chunk-errors.mjs';

const LEDGER_INSERT = `INSERT INTO kb_schema_ledger
  (version, name, applied_at, applied_by, backup_ref, statement_count, checksum)
  VALUES ($1, $2, $3, $4, $5, $6, $7)
  ON CONFLICT (version) DO NOTHING`;

/**
 * Apply the version — one transaction for the DDL and the ledger row.
 *
 * A failed statement rolls the whole transaction back: ZERO writes.
 * SA4E-461 Wave 2: the version identity is a parameter (default 10 — the
 * Wave 1 behaviour; `20` = `add_knowledge_chunk_project_id`).
 */
export async function applyChunkSchema(client, { statements, appliedBy, backupRef, appliedAt, version = VERSION_10, name = VERSION_10_NAME }) {
  const ledger = buildVersionedLedgerRow({ appliedBy, backupRef, statements, appliedAt }, version, name);
  await client.query('BEGIN');
  await runStatementsOrRollback(client, statements);
  await writeLedgerOrRollback(client, ledger);
  await client.query('COMMIT');
  return ledger;
}

/** Execute the ordered statements — a failure rolls the whole version back. */
async function runStatementsOrRollback(client, statements) {
  try {
    await runStatements(client, statements);
  } catch (err) {
    await client.query('ROLLBACK').catch((e) => console.error('[cleanup] ' + (e?.message ?? e)));
    throw new ChunkMigrationFailure(
      'KB_CHUNK_APPLY_FAILED',
      `the controlled apply failed and was rolled back: ${err?.message ?? err}`,
    );
  }
}

/** Write the ledger row — a failure rolls the whole version back. */
async function writeLedgerOrRollback(client, ledger) {
  try {
    await client.query(LEDGER_INSERT, [
      ledger.version, ledger.name, ledger.applied_at, ledger.applied_by,
      ledger.backup_ref, ledger.statement_count, ledger.checksum,
    ]);
  } catch (err) {
    await client.query('ROLLBACK').catch((e) => console.error('[cleanup] ' + (e?.message ?? e)));
    throw new RefusalError(
      'KB_CHUNK_LEDGER_WRITE_FAILED',
      `the ledger row could not be written — the transaction was rolled back: ${err?.message ?? err}`,
    );
  }
}

/** Execute the ordered statements of the version. */
async function runStatements(client, statements) {
  for (const statement of statements) {
    await client.query(statement);
  }
}
