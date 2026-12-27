/**
 * SA4E-454 — Regression test for the write path.
 *
 * A relationship kind that is NOT part of the contract (a kind emitted by a
 * future parser) must not abort the whole file store: the symbols still land,
 * the edge is stored under a contract kind and the ORIGINAL kind is preserved
 * in the free-form metadata column.
 *
 * The canonical kinds (references / dml / soql / trigger-on / wire /
 * apex-import) are stored verbatim — the schema now accepts them.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { SqliteWasmAdapter } from '../../../database/adapters/wasm/SqliteWasmAdapter.js';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { runMigrations } from '../../db/migrations.js';
import { storeResults } from '../indexer/storage.js';
import type { ExtractedRelationship, ParseResult, RelationshipKind } from '../types.js';

const PROJECT = 'p1';
const FILE = 'rules/RuleA.pega';

async function createDb(): Promise<SqliteWasmAdapter> {
  const db = new SqliteWasmAdapter(':memory:');
  await db.connect();
  await runMigrations(db as unknown as DatabaseAdapter, PROJECT);
  await db.runAsync(
    `INSERT INTO files (project_id, path, relative_path, language, content_hash, size_bytes)
     VALUES (?, ?, ?, 'pega', 'h1', 10)`,
    [PROJECT, `/${FILE}`, FILE],
  );
  return db;
}

function makeResult(relationships: ExtractedRelationship[]): ParseResult {
  return {
    symbols: [{
      name: 'RuleA', kind: 'pega-rule', filePath: FILE,
      startLine: 1, endLine: 1, signature: '{}',
    }],
    relationships,
    errors: [],
  };
}

describe('SA4E-454: storeResults relationship-kind handling', () => {
  let db: SqliteWasmAdapter;
  beforeEach(async () => { db = await createDb(); });
  afterEach(async () => { await db.disconnect(); });

  it('stores canonical kinds verbatim', async () => {
    const result = makeResult([
      { sourceSymbol: 'RuleA', targetSymbol: 'RuleB', kind: 'references', line: 1 },
      { sourceSymbol: 'RuleA', targetSymbol: 'RuleC', kind: 'dml', line: 2 },
    ]);
    await storeResults(db as unknown as DatabaseAdapter, FILE, result, PROJECT);

    const rows = await db.allAsync<{ kind: string }>('SELECT kind FROM relationships ORDER BY id');
    expect(rows.map((r) => r.kind)).toEqual(['references', 'dml']);
  });

  it('does not abort the file store when a future kind shows up', async () => {
    const futureKind = 'future-kind' as RelationshipKind;
    const result = makeResult([
      { sourceSymbol: 'RuleA', targetSymbol: 'RuleB', kind: futureKind, line: 1 },
    ]);

    await expect(
      storeResults(db as unknown as DatabaseAdapter, FILE, result, PROJECT),
    ).resolves.toBeDefined();

    const symbols = await db.allAsync<{ name: string }>('SELECT name FROM symbols');
    expect(symbols.map((s) => s.name)).toEqual(['RuleA']);
    const rel = await db.getAsync<{ kind: string; metadata: string | null }>(
      'SELECT kind, metadata FROM relationships',
    );
    expect(rel?.kind).toBe('uses');
    expect(JSON.parse(rel?.metadata ?? '{}').originalKind).toBe('future-kind');
  });
});
