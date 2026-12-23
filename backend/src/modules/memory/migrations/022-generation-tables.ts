/**
 * 022-generation-tables — the controlled migration — SA4E-462 (TDD §4.1, §10.1).
 *
 * ONE controlled transaction per version: the DDL and the ledger row of
 * version 22 are written in the SAME transaction; forward-only (no rollback);
 * idempotent (every statement is `IF NOT EXISTS` — a re-run converges).
 * This module is NEVER called by the boot path — only the controlled registry
 * (`runControlledMigration(22, ...)`) may invoke it (SA4E-460 / C2 pattern).
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { DialectHelper } from '../../../database/dialect/DialectHelper.js';
import {
  GENERATION_TABLES_VERSION, GENERATION_TABLES_NAME,
  buildCanonicalVersion22Statements, type GenerationMigrationEngine,
} from './022-generation-tables-ddl.js';
import {
  buildVersionedLedgerRow, type ChunkSchemaLedgerRow,
} from './chunk/ChunkSchemaLedger.js';

/** The options of one controlled apply of version 022. */
export interface GenerationMigration022Options {
  readonly appliedBy: string;
  readonly backupRef: string;
  readonly appliedAt?: string;
}

/** The measured outcome of one controlled apply. */
export interface GenerationMigration022Result {
  readonly engine: string;
  readonly version: number;
  readonly statementsExecuted: number;
  readonly ledger: ChunkSchemaLedgerRow;
}

/** The fail-LOUD error of the controlled migration — carries a refusal code. */
export class GenerationMigrationError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = 'GenerationMigrationError';
  }
}

/** Apply version 022 — the DDL and the ledger row in ONE transaction. */
export async function applyGenerationMigration022(
  db: DatabaseAdapter, options: GenerationMigration022Options,
): Promise<GenerationMigration022Result> {
  const engine = db.getEngine() as GenerationMigrationEngine;
  const statements = buildCanonicalVersion22Statements(engine);
  const ledger = buildVersionedLedgerRow(
    {
      appliedBy: options.appliedBy, backupRef: options.backupRef,
      statements: [...statements], appliedAt: options.appliedAt,
    },
    GENERATION_TABLES_VERSION, GENERATION_TABLES_NAME,
  );
  await db.transactionAsync(() => executeVersion022(db, statements, ledger));
  await assertTablesExist(db);
  return {
    engine, version: GENERATION_TABLES_VERSION,
    statementsExecuted: statements.length, ledger,
  };
}

/** Execute the DDL of the version + the ledger row — ONE transaction. */
async function executeVersion022(
  db: DatabaseAdapter, statements: readonly string[], ledger: ChunkSchemaLedgerRow,
): Promise<void> {
  for (const statement of statements) {
    await db.execAsync(statement);
  }
  await writeLedgerRow(db, ledger);
}

/** The §10.1 post-check — BOTH tables must exist after the apply. */
async function assertTablesExist(db: DatabaseAdapter): Promise<void> {
  const dialect = new DialectHelper(db.getEngine());
  for (const table of ['generation_citations', 'generation_jobs']) {
    const rows = await db.allAsync<{ ok?: unknown }>(dialect.tableExistsQuery(table));
    if (rows.length === 0) {
      throw new GenerationMigrationError(
        'GENERATION_POSTCHECK_FAILED', `${table} is missing after the version 022 apply`,
      );
    }
  }
}

/** Write the ledger row — idempotent (one row per controlled version). */
async function writeLedgerRow(db: DatabaseAdapter, ledger: ChunkSchemaLedgerRow): Promise<void> {
  const dialect = new DialectHelper(db.getEngine());
  const columns = ['version', 'name', 'applied_at', 'applied_by', 'backup_ref', 'statement_count', 'checksum'];
  const sql = dialect.insertIgnore('kb_schema_ledger', columns, 'version');
  await db.runAsync(sql, [
    ledger.version, ledger.name, ledger.applied_at, ledger.applied_by,
    ledger.backup_ref, ledger.statement_count, ledger.checksum,
  ]);
}
