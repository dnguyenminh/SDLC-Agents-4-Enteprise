/**
 * 020-add-knowledge-chunk-project-id — the controlled migration — SA4E-461 W2.
 *
 * TDD §4.1–§4.4: ONE controlled transaction per version (the DDL and the
 * ledger row of version 20 are written in the SAME transaction), forward-only
 * (no rollback — `KB_CHUNK_ROLLBACK_NOT_SUPPORTED`), idempotent (column-probe
 * on SQLite / `IF NOT EXISTS` on PG + backfill `WHERE project_id IS NULL`).
 *
 * F-7 pattern (DPG §4.6): the backfill runs INSIDE the apply transaction; a
 * timeout guard aborts and reports a long-running apply; the post-check
 * `COUNT(*) WHERE project_id IS NULL = 0` fails LOUD (`KB_CHUNK_BACKFILL_
 * INCOMPLETE`) — there is no silent NULL path. NOTE (B-32): `SqliteAdapter.
 * transactionAsync` is a NO-OP, so atomicity is real on PostgreSQL only; on
 * SQLite the version is idempotent — a re-run converges.
 *
 * This module is NEVER called by the boot path — only the controlled CLI
 * (`kb:chunk:migrate:apply` with `KB_CHUNK_TARGET_VERSION=20`) may invoke it.
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { DialectHelper } from '../../../database/dialect/DialectHelper.js';
import {
  CHUNK_VECTOR_PROJECT_VERSION, CHUNK_VECTOR_PROJECT_NAME,
  buildCanonicalVersion20Statements, type ChunkMigrationEngine,
} from './020-add-knowledge-chunk-project-id-ddl.js';
import {
  buildVersionedLedgerRow, type ChunkSchemaLedgerRow,
} from './chunk/ChunkSchemaLedger.js';
import { CLI_ERROR_CODES } from './chunk/cli-error-codes.js';

/** The F-7 timeout guard of one apply (DPG §4.6 — Wave 1 precedent: 300s). */
export const CHUNK_MIGRATION_TIMEOUT_MS = 300_000;

/** The options of one controlled apply of version 20. */
export interface ChunkMigration020Options {
  /** The actor that applies the version (the ledger `applied_by`). */
  readonly appliedBy: string;
  /** The reference of the verified backup (the ledger `backup_ref`). */
  readonly backupRef: string;
  /** The applied timestamp — injectable for a deterministic test. */
  readonly appliedAt?: string;
  /** The F-7 timeout guard override (milliseconds). */
  readonly timeoutMs?: number;
}

/** The measured outcome of one controlled apply. */
export interface ChunkMigration020Result {
  readonly engine: string;
  readonly version: number;
  readonly statementsExecuted: number;
  readonly statementsSkipped: readonly string[];
  readonly nullRowsAfterApply: number;
  readonly ledger: ChunkSchemaLedgerRow;
}

/** A fail-LOUD error of the controlled migration — carries a refusal code. */
export class KbChunkMigrationError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'KbChunkMigrationError';
  }
}

/**
 * Apply version 020 — the DDL and the ledger row in ONE transaction.
 *
 * The canonical statement list is the checksum source: engine-aware and
 * independent of what already existed in the catalogue.
 */
export async function applyChunkMigration020(
  db: DatabaseAdapter, options: ChunkMigration020Options,
): Promise<ChunkMigration020Result> {
  const engine = db.getEngine() as ChunkMigrationEngine;
  await assertChunkVectorTable(db);
  const canonical = buildCanonicalVersion20Statements(engine);
  const executable = await filterExistingColumns(db, engine, canonical);
  const ledger = buildVersionedLedgerRow(
    {
      appliedBy: options.appliedBy, backupRef: options.backupRef,
      statements: canonical, appliedAt: options.appliedAt,
    },
    CHUNK_VECTOR_PROJECT_VERSION, CHUNK_VECTOR_PROJECT_NAME,
  );
  const timeoutMs = options.timeoutMs ?? CHUNK_MIGRATION_TIMEOUT_MS;
  await withTimeout(
    db.transactionAsync(() => executeVersion020(db, executable, ledger)),
    timeoutMs,
  );
  const nullRows = await countNullProjectRows(db);
  return {
    engine,
    version: CHUNK_VECTOR_PROJECT_VERSION,
    statementsExecuted: executable.length,
    statementsSkipped: canonical.filter((statement) => !executable.includes(statement)),
    nullRowsAfterApply: nullRows,
    ledger,
  };
}

/** The fail-closed precondition — the 010 table must exist. */
async function assertChunkVectorTable(db: DatabaseAdapter): Promise<void> {
  const dialect = new DialectHelper(db.getEngine());
  const rows = await db.allAsync<{ ok?: unknown }>(dialect.tableExistsQuery('knowledge_chunk_vector'));
  if (rows.length === 0) {
    throw new KbChunkMigrationError(CLI_ERROR_CODES.PREREQUISITE_MISSING,
      'knowledge_chunk_vector is missing — apply version 010 first');
  }
}

/** Execute the DDL of the version + the post-check + the ledger row — ONE tx. */
async function executeVersion020(
  db: DatabaseAdapter, statements: readonly string[], ledger: ChunkSchemaLedgerRow,
): Promise<void> {
  for (const statement of statements) {
    try {
      await db.execAsync(statement);
    } catch (err) {
      // PostgreSQL: SET NOT NULL fails LOUD on a remaining NULL row — map the
      // violation onto the unified backfill code (fail-closed, no silent path).
      if (isNullViolation(err)) {
        throw new KbChunkMigrationError(CLI_ERROR_CODES.BACKFILL_INCOMPLETE,
          'the backfill left NULL project_id rows — the version was rolled back');
      }
      throw err;
    }
  }
  // F-7 post-check (DPG §4.6 — MANDATORY): 0 NULL rows after the apply.
  const nullRows = await countNullProjectRows(db);
  if (nullRows > 0) {
    throw new KbChunkMigrationError(CLI_ERROR_CODES.BACKFILL_INCOMPLETE,
      `the backfill is incomplete: ${nullRows} row(s) still have project_id IS NULL`);
  }
  await writeLedgerRow(db, ledger);
}

/** Is the error a PostgreSQL NOT NULL violation on the backfilled column? */
function isNullViolation(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /null value in column "project_id"|violates not-null constraint/i.test(message);
}

/** The F-7 timeout guard — a long-running apply aborts and reports. */
async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new KbChunkMigrationError(CLI_ERROR_CODES.APPLY_TIMEOUT,
      `the controlled apply exceeded ${timeoutMs}ms — abort and report (DPG §4.6)`)), timeoutMs);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** The backfill completeness counter (must be 0 after a successful apply). */
async function countNullProjectRows(db: DatabaseAdapter): Promise<number> {
  const row = await db.getAsync<{ cnt: number }>(
    'SELECT COUNT(*) AS cnt FROM knowledge_chunk_vector WHERE project_id IS NULL',
  );
  return Number(row?.cnt ?? 0);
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

/**
 * Drop the ALTER statements whose column already exists (SQLite has no
 * `ADD COLUMN IF NOT EXISTS` — the column is probed with `PRAGMA table_info`,
 * the pattern of migrations 009/010). PostgreSQL keeps every statement:
 * `IF NOT EXISTS` / re-runnable backfill / `CREATE INDEX IF NOT EXISTS` make
 * them idempotent.
 */
async function filterExistingColumns(
  db: DatabaseAdapter, engine: ChunkMigrationEngine, statements: readonly string[],
): Promise<string[]> {
  if (engine !== 'sqlite') return [...statements];
  const rows = await db.allAsync<{ name: string }>(`PRAGMA table_info('knowledge_chunk_vector')`);
  const columns = new Set(rows.map((row) => row.name));
  const executable: string[] = [];
  for (const statement of statements) {
    const parsed = parseAlterColumn(statement);
    if (!parsed || !columns.has(parsed.column)) executable.push(statement);
  }
  return executable;
}

/** Parse `ALTER TABLE <t> ADD COLUMN <c> ...` — `null` for other statements. */
function parseAlterColumn(statement: string): { table: string; column: string } | null {
  const match = /^ALTER TABLE\s+(\w+)\s+ADD COLUMN\s+(\w+)/i.exec(statement.trim());
  return match ? { table: match[1], column: match[2] } : null;
}
