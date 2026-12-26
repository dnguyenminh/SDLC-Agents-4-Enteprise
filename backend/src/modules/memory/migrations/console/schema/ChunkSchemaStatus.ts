/**
 * SA4E-479 — read-only hybrid chunk schema status for the Admin Migrations
 * Console (Delta 1). Probes ONLY through `executors/support/schema-probe.ts`
 * — no new SQL strings. Errors propagate (no silent swallowing).
 */
import type { DatabaseAdapter } from '../../../../../database/adapters/DatabaseAdapter.js';
import {
  CHUNK_MIGRATION_VERSION, CHUNK_SCHEMA_TABLES,
} from '../../010-add-knowledge-chunk-ddl.js';
import {
  CHUNK_VECTOR_PROJECT_INDEX, CHUNK_VECTOR_PROJECT_VERSION,
} from '../../020-add-knowledge-chunk-project-id-ddl.js';
import { columnsOf, indexExists, readLedger, tableExists } from '../executors/support/schema-probe.js';
import type { ChunkSchemaStatus } from '../models/ChunkSchemaStatus.js';

/** The table owning the 020 predicate column. */
const VECTOR_TABLE = 'knowledge_chunk_vector';
const VECTOR_COLUMN = 'project_id';

/** The console + generation tables reported alongside the chunk schema. */
const CONSOLE_TABLES = ['migration_jobs', 'migration_backups'] as const;
const GENERATION_TABLES = ['generation_citations', 'generation_jobs'] as const;

/** The controlled ledger versions probed (010 chunk schema, 020 project id). */
const LEDGER_VERSIONS = [CHUNK_MIGRATION_VERSION, CHUNK_VECTOR_PROJECT_VERSION];

/** Read-only schema status of the hybrid chunk schema + console tables. */
export async function chunkSchemaStatus(db: DatabaseAdapter): Promise<ChunkSchemaStatus> {
  const missing = await hybridChunkMissing(db);
  const ledger = await readLedger(db, LEDGER_VERSIONS);
  return {
    hybridChunkSchemaMissing: missing.length > 0,
    missing,
    ledgerVersions: ledger.map((row) => row.version),
    consoleTables: await presenceOf(db, CONSOLE_TABLES),
    generationTables: await presenceOf(db, GENERATION_TABLES),
  };
}

/** Root-cause absent objects of the hybrid chunk schema (010 tables + 020 column/index). */
async function hybridChunkMissing(db: DatabaseAdapter): Promise<string[]> {
  const missing: string[] = [];
  for (const table of CHUNK_SCHEMA_TABLES) {
    if (!(await tableExists(db, table))) missing.push(table);
  }
  // The column/index probes only make sense when their owning table exists.
  if (!(await tableExists(db, VECTOR_TABLE))) return missing;
  const columns = await columnsOf(db, VECTOR_TABLE);
  if (!columns.has(VECTOR_COLUMN)) missing.push(`${VECTOR_TABLE}.${VECTOR_COLUMN}`);
  if (!(await indexExists(db, CHUNK_VECTOR_PROJECT_INDEX))) missing.push(CHUNK_VECTOR_PROJECT_INDEX);
  return missing;
}

/** Presence flags of the given tables (a missing table reads as false). */
async function presenceOf<T extends string>(
  db: DatabaseAdapter, tables: readonly T[],
): Promise<Record<T, boolean>> {
  const result = {} as Record<T, boolean>;
  for (const table of tables) result[table] = await tableExists(db, table);
  return result;
}