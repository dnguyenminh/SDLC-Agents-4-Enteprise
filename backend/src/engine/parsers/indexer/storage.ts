/**
 * Indexer storage — persists parse results (symbols) to DB.
 * SA4E-45: Uses async DatabaseAdapter methods for cross-engine support.
 *
 * The relationship writer lives in ./storage-relationships.js (size gate) and
 * is re-exported here so the public import path stays unchanged.
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { DialectHelper } from '../../../database/dialect/DialectHelper.js';
import pino from 'pino';
import type { ParseResult } from '../types.js';
import { scrubSecretValues } from '../languages/salesforce-meta/helpers.js';
import { storeRelationships } from './storage-relationships.js';

const logger = pino({ name: 'indexer-storage' });

/** Symbol kinds whose source body is persisted for LLM enrichment. */
const BODY_KINDS = new Set([
  'function', 'method', 'arrow_function', 'generator', 'function_declaration',
  'constructor', 'trigger',
  'class', 'apex_class', 'interface', 'enum',
]);

/** Minimum body length (lines) worth persisting. */
const MIN_BODY_LINES = 3;

/** INSERT statement for a symbol row. */
const INSERT_SYMBOL_SQL = 'INSERT INTO symbols (project_id, file_id, name, kind, signature, start_line, end_line, parent_symbol, visibility, doc_comment) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';

/** Resolve the file row for a path within a tenant scope (SA4E-41). */
export async function findScopedFileId(
  adapter: DatabaseAdapter, filePath: string, projectId: string,
): Promise<number | undefined> {
  const row = await adapter.getAsync<{ id: number }>(
    'SELECT id FROM files WHERE relative_path = ? AND project_id = ?',
    [filePath, projectId],
  );
  return row?.id;
}

/** Insert the extracted symbols of a file and collect their DB ids. */
async function insertSymbols(
  adapter: DatabaseAdapter, fileId: number, result: ParseResult, projectId: string,
  symbolIds: Map<string, number>,
): Promise<void> {
  for (const sym of result.symbols) {
    const info = await adapter.runAsync(INSERT_SYMBOL_SQL, [
      projectId, fileId, sym.name, sym.kind, sym.signature,
      sym.startLine, sym.endLine, sym.parentName ?? null,
      sym.isExported ? 'export' : null, sym.docComment ?? null,
    ]);
    symbolIds.set(sym.name, info.lastInsertRowid as number);
  }
}

/**
 * SA4E-104: JSP fallback — if the parser returned no symbols for .jsp files,
 * create a minimal jsp_page symbol to prevent complete symbol loss.
 */
async function insertJspFallback(
  adapter: DatabaseAdapter, fileId: number, filePath: string, projectId: string,
  symbolIds: Map<string, number>,
): Promise<void> {
  if (!filePath.toLowerCase().endsWith('.jsp')) return;
  if (symbolIds.size > 0) return;
  const name = filePath.split(/[\\/]\.jsp$/i).pop() || filePath;
  await adapter.runAsync(INSERT_SYMBOL_SQL, [
    projectId, fileId, name, 'jsp_page', '', 1, 1, null, null, null,
  ]);
  symbolIds.set(name, 0);
}

export async function storeResults(
  adapter: DatabaseAdapter, filePath: string, result: ParseResult, projectId: string,
): Promise<Map<string, number>> {
  const symbolIds = new Map<string, number>();
  await adapter.transactionAsync(async () => {
    const fileId = await findScopedFileId(adapter, filePath, projectId);
    if (!fileId) return;
    await adapter.runAsync('DELETE FROM symbols WHERE file_id = ?', [fileId]);
    // SA4E-104: DELETE relationships outside try/catch — PG aborts tx on any error.
    // Safe: relationships table always exists after migrations. If it somehow doesn't,
    // the error propagates → transaction rolls back → file re-indexed next cycle.
    await adapter.runAsync(
      'DELETE FROM relationships WHERE file_path = ? AND project_id = ?',
      [filePath, projectId],
    );
    await insertSymbols(adapter, fileId, result, projectId, symbolIds);
    await insertJspFallback(adapter, fileId, filePath, projectId, symbolIds);
    // SA4E-104: Store relationships without try/catch — let errors propagate.
    // If a relationship INSERT fails, entire tx rolls back (symbols re-inserted next cycle).
    await storeRelationships(adapter, filePath, result, projectId, symbolIds);
  });
  return symbolIds;
}

export async function storeJspFallback(
  adapter: DatabaseAdapter, filePath: string, projectId: string,
): Promise<void> {
  await adapter.transactionAsync(async () => {
    const fileId = await findScopedFileId(adapter, filePath, projectId);
    if (!fileId) return;
    const name = filePath.split(/[\\/]\.jsp$/i).pop();
    await adapter.runAsync(INSERT_SYMBOL_SQL, [
      projectId, fileId, name, 'jsp_page', '', 1, 1, null, null, null,
    ]);
  });
}

export async function storeRegexResults(
  adapter: DatabaseAdapter, filePath: string,
  symbols: ReadonlyArray<{ name: string; kind: string; signature: string; startLine: number; endLine: number; parentSymbol: string | null; visibility: string | null; docComment: string | null }>,
  projectId: string,
): Promise<void> {
  await adapter.transactionAsync(async () => {
    const fileId = await findScopedFileId(adapter, filePath, projectId);
    if (!fileId) return;
    await adapter.runAsync('DELETE FROM symbols WHERE file_id = ?', [fileId]);
    for (const sym of symbols) {
      await adapter.runAsync(INSERT_SYMBOL_SQL, [
        projectId, fileId, sym.name, sym.kind, sym.signature,
        sym.startLine, sym.endLine, sym.parentSymbol, sym.visibility, sym.docComment,
      ]);
    }
  });
}

/**
 * Store the source body of function-like AND class-like symbols so LLM
 * enrichment can generate pseudo code for them too.
 */
export async function extractAndStoreBodies(
  adapter: DatabaseAdapter, filePath: string, source: string,
  result: ParseResult, symbolIds: Map<string, number>, projectId: string,
): Promise<void> {
  try {
    const validIds = Array.from(symbolIds.values()).filter(v => v > 0);
    if (validIds.length === 0) {
      logger.warn({ filePath, projectId, mapSize: symbolIds.size }, '[storage] extractAndStoreBodies: symbolIds all zero or empty — skipping');
      return;
    }
    const dialect = new DialectHelper(adapter.getEngine());
    const insertSql = dialect.upsert(
      'body_embeddings',
      ['project_id', 'symbol_id', 'chunk_index', 'embedding', 'token_count'],
      'project_id, symbol_id, chunk_index',
      ['embedding', 'token_count'],
    );
    const lines = source.split('\n');
    for (const sym of result.symbols) {
      await storeSymbolBody(adapter, insertSql, sym, symbolIds, lines, projectId);
    }
  } catch (err) {
    logger.warn({ err, filePath, projectId }, '[storage] Failed to extract/store bodies (continuing)');
  }
}

/** Store the body of one symbol when it is long enough and body-worthy. */
async function storeSymbolBody(
  adapter: DatabaseAdapter, insertSql: string,
  sym: { name: string; kind: string; startLine: number; endLine: number },
  symbolIds: Map<string, number>, lines: string[], projectId: string,
): Promise<void> {
  if (!BODY_KINDS.has(sym.kind)) return;
  const symbolId = symbolIds.get(sym.name);
  if (!symbolId) return;
  const bodyLines = lines.slice(sym.startLine - 1, sym.endLine);
  if (bodyLines.length < MIN_BODY_LINES) return;
  // F-03: redact secret element values before persisting body/source.
  const bodyText = scrubSecretValues(bodyLines.join('\n'));
  const tokenCount = bodyText.split(/\s+/).filter(Boolean).length;
  const textBuffer = Buffer.from(bodyText, 'utf-8');
  await adapter.runAsync(insertSql, [projectId, symbolId, 0, textBuffer, tokenCount]);
}
