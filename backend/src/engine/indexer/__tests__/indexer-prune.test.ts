/**
 * Unit tests for pruneDeletedFiles (DEFECT-UAT-01 Root Cause #1).
 * Verifies orphan cleanup across files, symbols, relationships, graph_edges,
 * graph_nodes while keeping active files and other tenants untouched.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { SqliteAdapter } from '../../../database/adapters/SqliteAdapter.js';
import { runMigrations } from '../../db/migrations.js';
import { pruneDeletedFiles } from '../indexer-prune.js';
import type { ScannedFile } from '../file-scanner.js';
import { silentLogger } from '../../../__tests__/sa4e-testkit.js';

const GRAPH_DDL = `
CREATE TABLE IF NOT EXISTS graph_nodes (
  entry_id TEXT PRIMARY KEY, label TEXT NOT NULL DEFAULT '', type TEXT NOT NULL DEFAULT 'CODE',
  tier TEXT NOT NULL DEFAULT 'CODE', project_id TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS graph_edges (
  id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT NOT NULL, target TEXT NOT NULL,
  weight REAL NOT NULL DEFAULT 0.5, rel_type TEXT NOT NULL DEFAULT 'CALLS'
);
`;

function makeScanned(rel: string): ScannedFile {
  return {
    absolutePath: `/ws/${rel}`, relativePath: rel, language: 'typescript',
    contentHash: 'h1', sizeBytes: 10, lineCount: 1,
  };
}

async function seedFileWithSymbol(
  db: SqliteAdapter, projectId: string, rel: string, symName: string,
): Promise<{ fileId: number; symId: number }> {
  const f = await db.runAsync(
    `INSERT INTO files (project_id, path, relative_path, language, content_hash, size_bytes, line_count)
     VALUES (?, ?, ?, 'typescript', 'h1', 10, 1)`,
    [projectId, `/ws/${rel}`, rel],
  );
  const fileId = Number(f.lastInsertRowid);
  const s = await db.runAsync(
    `INSERT INTO symbols (project_id, file_id, name, kind, start_line, end_line) VALUES (?, ?, ?, 'class', 1, 5)`,
    [projectId, fileId, symName],
  );
  return { fileId, symId: Number(s.lastInsertRowid) };
}

describe('pruneDeletedFiles', () => {
  let db: SqliteAdapter;

  beforeEach(async () => {
    db = new SqliteAdapter(':memory:');
    await db.connect();
    await runMigrations(db as any, 'proj-a');
    await db.execAsync(GRAPH_DDL);
  });

  afterEach(async () => {
    if (db.isConnected()) await db.disconnect();
  });

  it('prunes deleted files and their symbols, relationships, graph_edges, graph_nodes without touching live files or other projects', async () => {
    const keepA = await seedFileWithSymbol(db, 'proj-a', 'src/keep.ts', 'KeepClass');
    const delA = await seedFileWithSymbol(db, 'proj-a', 'src/deleted.ts', 'DeletedClass');
    const otherB = await seedFileWithSymbol(db, 'proj-b', 'src/deleted.ts', 'DeletedClass');

    await db.runAsync(
      `INSERT INTO relationships (project_id, source_symbol_id, target_symbol, target_symbol_id, kind, file_path, line)
       VALUES ('proj-a', ?, 'KeepClass', ?, 'calls', 'src/deleted.ts', 2),
              ('proj-a', ?, 'DeletedClass', ?, 'calls', 'src/keep.ts', 3),
              ('proj-b', ?, 'DeletedClass', ?, 'calls', 'src/deleted.ts', 2)`,
      [delA.symId, keepA.symId, keepA.symId, delA.symId, otherB.symId, otherB.symId],
    );
    await db.runAsync(
      `INSERT INTO graph_nodes (entry_id, label, project_id) VALUES (?, 'Keep', 'proj-a'), (?, 'Del', 'proj-a'), (?, 'Other', 'proj-b')`,
      [`code:${keepA.symId}`, `code:${delA.symId}`, `code:${otherB.symId}`],
    );
    await db.runAsync(
      `INSERT INTO graph_edges (source, target, rel_type) VALUES (?, ?, 'CALLS'), (?, ?, 'CALLS'), (?, ?, 'CALLS')`,
      [`code:${delA.symId}`, `code:${keepA.symId}`, `code:${keepA.symId}`, `code:${delA.symId}`, `code:${otherB.symId}`, `code:${otherB.symId}`],
    );

    const pruned = await pruneDeletedFiles(db as any, 'proj-a', [makeScanned('src/keep.ts')], silentLogger());
    expect(pruned).toBe(1);

    const filesA = await db.allAsync<{ relative_path: string }>(`SELECT relative_path FROM files WHERE project_id = 'proj-a'`);
    expect(filesA.map((r) => r.relative_path)).toEqual(['src/keep.ts']);
    const symsA = await db.allAsync<{ name: string }>(`SELECT name FROM symbols WHERE project_id = 'proj-a'`);
    expect(symsA.map((r) => r.name)).toEqual(['KeepClass']);

    const relsA = await db.allAsync<{ source_symbol_id: number; target_symbol_id: number | null }>(
      `SELECT source_symbol_id, target_symbol_id FROM relationships WHERE project_id = 'proj-a'`,
    );
    expect(relsA).toEqual([{ source_symbol_id: keepA.symId, target_symbol_id: null }]);

    const edges = await db.allAsync<{ source: string }>(`SELECT source FROM graph_edges`);
    expect(edges.map((e) => e.source)).toEqual([`code:${otherB.symId}`]);
    const nodes = await db.allAsync<{ entry_id: string }>(`SELECT entry_id FROM graph_nodes ORDER BY entry_id`);
    expect(nodes.map((n) => n.entry_id).sort()).toEqual([`code:${keepA.symId}`, `code:${otherB.symId}`].sort());

    // Tenant B untouched
    const filesB = await db.allAsync<{ relative_path: string }>(`SELECT relative_path FROM files WHERE project_id = 'proj-b'`);
    expect(filesB.map((r) => r.relative_path)).toEqual(['src/deleted.ts']);
  });
});
