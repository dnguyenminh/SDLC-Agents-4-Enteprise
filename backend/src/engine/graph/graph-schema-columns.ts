/**
 * Column helpers for the graph migrator.
 * Split out of graph-schema-ddl.ts so every module stays within the repo size
 * gate (≤ 200 lines/file, ≤ 20 logical SLOC per function).
 */

import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import pino from 'pino';

const logger = pino({ name: 'graph-migrator' });

/** Enhanced symbol columns added for tree-sitter (KSA-145/153). */
const ENHANCED_SYMBOL_COLUMNS = [
  { name: 'parameters', type: 'TEXT' },
  { name: 'return_type', type: 'TEXT' },
  { name: 'parent_symbol_id', type: 'INTEGER' },
  { name: 'decorators', type: 'TEXT' },
  { name: 'complexity', type: 'INTEGER' },
  { name: 'is_async', type: 'INTEGER DEFAULT 0' },
  { name: 'is_exported', type: 'INTEGER DEFAULT 0' },
  { name: 'doc_comment_full', type: 'TEXT' },
  { name: 'modifiers', type: 'TEXT' },
] as const;

/** SA4E-107: Enrichment columns for LLM-generated metadata. */
const ENRICHMENT_COLUMNS = [
  { name: 'summary', type: 'TEXT' },
  { name: 'pseudo_code', type: 'TEXT' },
  { name: 'llm_tags', type: 'TEXT' },
  { name: 'enrichment_status', type: 'TEXT' },
  { name: 'enriched_at', type: 'TEXT' },
  { name: 'enrichment_meta', type: 'TEXT' },
] as const;

/** One ALTER TABLE column definition. */
interface ColumnDef { name: string; type: string }

/** Add the missing columns of `columns` to the symbols table (idempotent). */
async function addMissingColumns(
  adapter: DatabaseAdapter, columns: readonly ColumnDef[],
): Promise<number> {
  const existing = await getExistingColumns(adapter, 'symbols');
  let added = 0;
  for (const col of columns) {
    if (existing.has(col.name)) continue;
    try {
      await adapter.execAsync(`ALTER TABLE symbols ADD COLUMN ${col.name} ${col.type}`);
      added++;
    } catch (err) {
      logger.debug({ err, col: col.name }, '[migrator] ALTER TABLE failed (column may already exist)');
    }
  }
  return added;
}

/** Create the indexes that back the enhanced symbol columns (best effort). */
async function createEnhancedIndexes(adapter: DatabaseAdapter): Promise<void> {
  try {
    await adapter.execAsync('CREATE INDEX IF NOT EXISTS idx_sym_parent ON symbols(parent_symbol_id)');
    await adapter.execAsync('CREATE INDEX IF NOT EXISTS idx_sym_exported ON symbols(is_exported)');
    await adapter.execAsync('CREATE INDEX IF NOT EXISTS idx_sym_file_kind ON symbols(file_id, kind)');
  } catch (err) {
    logger.debug({ err }, '[migrator] CREATE INDEX failed (index may already exist)');
  }
}

/** Create the indexes that back the enrichment columns (best effort). */
async function createEnrichmentIndexes(adapter: DatabaseAdapter): Promise<void> {
  try {
    await adapter.execAsync('CREATE INDEX IF NOT EXISTS idx_symbols_enrichment_status ON symbols(enrichment_status)');
    await adapter.execAsync('CREATE INDEX IF NOT EXISTS idx_symbols_project_enrichment ON symbols(project_id, enrichment_status)');
  } catch (err) {
    logger.debug({ err }, '[migrator] CREATE INDEX failed (index may already exist)');
  }
}

export async function addEnhancedSymbolColumns(adapter: DatabaseAdapter): Promise<void> {
  const added = await addMissingColumns(adapter, ENHANCED_SYMBOL_COLUMNS);
  if (added === 0) return;
  logger.error(`[graph-migrator] Added ${added} enhanced symbol columns`);
  await createEnhancedIndexes(adapter);
}

/** SA4E-107: Add enrichment columns to symbols table (idempotent). */
export async function addEnrichmentColumns(adapter: DatabaseAdapter): Promise<void> {
  const added = await addMissingColumns(adapter, ENRICHMENT_COLUMNS);
  if (added > 0) logger.error(`[graph-migrator] Added ${added} enrichment columns`);
  await createEnrichmentIndexes(adapter);
}

export async function getExistingColumns(
  adapter: DatabaseAdapter, table: string,
): Promise<Set<string>> {
  try {
    // PostgreSQL: information_schema
    const pg = await adapter.allAsync<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_name = $1`,
      [table],
    );
    if (pg.length > 0) return new Set(pg.map(r => r.column_name));
  } catch (err) { logger.debug({ err }, '[migrator] SQLite fallback '); }
  try {
    const sqlite = await adapter.allAsync<{ name: string }>(
      `SELECT name FROM pragma_table_info('${table}')`,
    );
    return new Set(sqlite.map(r => r.name));
  } catch (err) {
    logger.debug({ err, table }, '[migrator] SQLite column introspection failed');
    return new Set();
  }
}
