/**
 * Versioned migration steps (V1–V4) + shared column helpers, split out of
 * migrations.ts so every module stays within the 200-line standard
 * (SA4E-223 / BR-18). SA4E-53: uses QueryDatabaseAdapter (no raw handle).
 */

import pino from 'pino';
import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { SCHEMA_V1 } from './schema.js';
import { getExistingColumns } from './db-columns.js';

export { getExistingColumns } from './db-columns.js';
export { applyGraphMigrationsSync } from './migration-graph-steps.js';

const logger = pino({ name: 'migrations' });

/** A single versioned migration: executed once, tracked in schema_version. */
export interface Migration {
  version: number;
  description: string;
  sql: string;
}

/** Pattern metadata columns added in V2. */
const MIGRATION_V2_COLUMNS = [
  'di_style',
  'error_handling',
  'naming_convention',
  'logging_framework',
  'testing_framework',
  'purpose',
] as const;

/** Apply the base engine schema (idempotent — every statement is IF NOT EXISTS). */
export async function applyMemorySchema(db: QueryDatabaseAdapter): Promise<void> {
  try {
    await db.execAsync(SCHEMA_V1);
  } catch (err) {
    logger.error({ err }, '[migrations] Memory schema error (graceful):');
  }
}

/** Execute one migration SQL blob and record its version. */
export async function applyMigration(db: QueryDatabaseAdapter, migration: Migration): Promise<void> {
  await db.execAsync(migration.sql);
  await db.runAsync('INSERT INTO schema_version (version) VALUES (?)', [migration.version]);
  logger.error(`[migrations] v${migration.version} applied`);
}

/** Migration V2 — Add pattern metadata columns to modules table. */
export async function applyMigrationV2(db: QueryDatabaseAdapter): Promise<void> {
  try {
    const existing = await getExistingColumns(db, 'modules');
    let added = 0;

    for (const col of MIGRATION_V2_COLUMNS) {
      if (!existing.has(col)) {
        await db.execAsync(`ALTER TABLE modules ADD COLUMN ${col} TEXT DEFAULT NULL`);
        added++;
      }
    }

    await db.runAsync('INSERT OR REPLACE INTO schema_version (version) VALUES (?)', [2]);
    logger.error(`[migrations] V2: Added ${added} pattern columns`);
  } catch (err) {
    logger.error({ err }, `[migrations] V2 error (graceful degradation):`);
  }
}

/** Memory tables dropped + recreated by migration V4. */
const MEMORY_TABLES = [
  'knowledge_entries', 'knowledge_vectors', 'knowledge_graph_edges',
  'consolidation_log', 'memory_sessions', 'memory_audit',
  'conversation_turns', 'entity_index', 'agent_scope_config',
  'quality_scores', 'tags', 'entry_tags', 'citations',
  'attachments', 'templates', 'feedback', 'reminders',
  'search_log', 'popular_queries', 'knowledge_fts',
];

/** Drop the memory tables (FK enforcement suspended while dropping). */
async function dropMemoryTables(db: QueryDatabaseAdapter): Promise<void> {
  await db.execAsync('PRAGMA foreign_keys=OFF;');
  for (const table of MEMORY_TABLES) {
    await db.execAsync(`DROP TABLE IF EXISTS ${table};`);
  }
  await db.execAsync('PRAGMA foreign_keys=ON;');
}

/** Migration V4 — drop + recreate the memory tables from SCHEMA_V1. */
export async function applyMigrationV4(db: QueryDatabaseAdapter): Promise<void> {
  try {
    await dropMemoryTables(db);
    await applyMemorySchema(db);
    await db.runAsync('INSERT OR REPLACE INTO schema_version (version) VALUES (?)', [4]);
    logger.error('[migrations] V4: Memory tables dropped and recreated');
  } catch (err) {
    logger.error({ err }, `[migrations] V4 error:`);
  }
}
