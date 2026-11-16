/**
 * SA4E-411 DEV-FIX-1 / SA4E-419 — atomic chunk+embed, deep symbol nesting,
 * mandatory source loader, vector size validation (TA-REVIEW-A 419 B2/B3/B4).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { SqliteAdapter } from '../../../database/adapters/SqliteAdapter.js';
import { applyMigrationV6 } from '../../db/migration-v6.js';
import { chunkFile, type ChunkSymbolInput } from '../ast-chunker.js';
import { embedSnapshotChunks, ensureSnapshotChunks } from '../embedding-pipeline.js';

const P = 'proj1';
const MODEL = { modelKey: 'm', modelVersion: '1', dimensions: 4, preprocessingVersion: 'p', tokenizerVersion: 't', chunkerVersion: 'c' };
const vec = (n = 4) => Buffer.from(new Float32Array(n).fill(0.5).buffer);
const SRC = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join('\n');

const sym = (id: string, name: string, kind: string, s: number, e: number, parentId: string | null): ChunkSymbolInput => ({
  id, name, kind, signature: `${kind} ${name}`, docComment: null, startLine: s, endLine: e, parentId, sfrId: 'f1', isExternal: false,
});

describe('SA4E-419 B3 — chunkFile covers the whole symbol tree', () => {
  it('nested class > class > method > local function: every level gets a chunk', () => {
    const chunks = chunkFile({
      filePath: 'a.ts', source: SRC, depsBySymbolId: new Map(),
      symbols: [
        sym('o', 'Outer', 'class', 1, 30, null),
        sym('i', 'Inner', 'class', 2, 20, 'o'),
        sym('m', 'run', 'method', 3, 10, 'i'),
        sym('l', 'helper', 'function', 4, 6, 'm'),
      ],
    });
    const byId = Object.fromEntries(chunks.map((c) => [c.id, c.type]));
    expect(byId).toEqual({
      Outer: 'SKELETON',
      'Outer#Inner': 'SKELETON', // nested container has its own skeleton
      'Outer#Inner#run': 'BODY',
      'Outer#Inner#run#helper': 'BODY', // child of a method is not dropped
    });
  });

  it('top-level function with a nested function keeps both', () => {
    const chunks = chunkFile({
      filePath: 'a.ts', source: SRC, depsBySymbolId: new Map(),
      symbols: [sym('f', 'outerFn', 'function', 1, 10, null), sym('g', 'innerFn', 'function', 2, 5, 'f')],
    });
    expect(chunks.map((c) => c.id)).toEqual(['outerFn', 'outerFn#innerFn']);
  });

  it('2-level layout (existing contract) is unchanged', () => {
    const chunks = chunkFile({
      filePath: 'a.ts', source: SRC, depsBySymbolId: new Map(),
      symbols: [sym('c', 'Svc', 'class', 1, 10, null), sym('m', 'go', 'method', 2, 5, 'c')],
    });
    expect(chunks.map((c) => [c.id, c.type])).toEqual([['Svc', 'SKELETON'], ['Svc#go', 'BODY']]);
  });
});

describe('SA4E-419 B2/B4 — pipeline integrity', () => {
  let adapter: SqliteAdapter;
  beforeEach(async () => {
    adapter = new SqliteAdapter(':memory:');
    await adapter.connect();
    adapter.exec(`CREATE TABLE schema_version (version INTEGER PRIMARY KEY, applied_at TEXT DEFAULT (datetime('now')));
      INSERT INTO schema_version (version) VALUES (5);`);
    await applyMigrationV6(adapter as any);
    adapter.exec(`
      INSERT INTO repository (id, project_id, display_name) VALUES ('r1', '${P}', 'repo');
      INSERT INTO git_commit (id, project_id, repository_id, commit_sha) VALUES ('c1', '${P}', 'r1', 'sha');
      INSERT INTO source_file_revision (id, project_id, repository_id, commit_id, relative_path, content_hash)
        VALUES ('f1', '${P}', 'r1', 'c1', 'src/A.ts', 'h1');
      INSERT INTO code_index_snapshot (id, project_id, repository_id, commit_id, config_fingerprint, code_model_version, status)
        VALUES ('S1', '${P}', 'r1', 'c1', 'fp', 'v1', 'BUILDING');
      INSERT INTO code_symbol (id, project_id, snapshot_id, sfr_id, name, kind, signature, start_line, end_line, parent_id) VALUES
        ('cls', '${P}', 'S1', 'f1', 'A', 'class', 'class A', 1, 20, NULL),
        ('m1', '${P}', 'S1', 'f1', 'one', 'method', 'one()', 2, 6, 'cls'),
        ('m2', '${P}', 'S1', 'f1', 'two', 'method', 'two()', 7, 12, 'cls');`);
  });
  afterEach(async () => { if (adapter.isConnected()) await adapter.disconnect(); });
  const count = (t: string) => adapter.get<{ c: number }>(`SELECT COUNT(*) c FROM ${t}`)?.c;
  const loader = async () => SRC;

  /** Proxy that throws on the n-th INSERT matching `needle`. */
  const failingOn = (needle: string, nth: number) => {
    let seen = 0;
    return new Proxy(adapter as any, {
      get(target, prop) {
        if (prop !== 'runAsync') return typeof target[prop] === 'function' ? target[prop].bind(target) : target[prop];
        return async (sql: string, params?: unknown[]) => {
          if (sql.includes(needle) && ++seen === nth) throw new Error('injected failure');
          return target.runAsync(sql, params);
        };
      },
    });
  };

  it('B2: a failure mid-chunking leaves NO partial chunks and a retry completes', async () => {
    await expect(ensureSnapshotChunks(failingOn('INSERT INTO code_chunk_fts', 2), 'S1', P, loader)).rejects.toThrow(/injected/);
    expect(count('code_chunk')).toBe(0);
    expect(count('code_chunk_fts')).toBe(0);
    expect(await ensureSnapshotChunks(adapter as any, 'S1', P, loader)).toBe(true);
    expect(count('code_chunk')).toBe(3);
  });

  it('B2: a failing embedFn leaves no orphan embedding_set; retry with the same model works', async () => {
    let calls = 0;
    const flaky = () => { if (++calls === 2) throw new Error('model crashed'); return vec(); };
    await expect(embedSnapshotChunks(adapter as any, 'S1', P, MODEL, flaky, loader)).rejects.toThrow(/model crashed/);
    expect(count('embedding_set')).toBe(0);
    expect(count('code_embedding')).toBe(0);
    const ok = await embedSnapshotChunks(adapter as any, 'S1', P, MODEL, () => vec(), loader);
    expect(ok.embeddedCount).toBe(3);
  });

  it('B2: a failing code_embedding insert rolls the embedding_set back too', async () => {
    await expect(
      embedSnapshotChunks(failingOn('INSERT INTO code_embedding', 2), 'S1', P, MODEL, () => vec(), loader),
    ).rejects.toThrow(/injected/);
    expect(count('embedding_set')).toBe(0);
    expect(count('code_embedding')).toBe(0);
  });

  it('B2: embedding with the same model key twice is idempotent (reuses the complete set)', async () => {
    const first = await embedSnapshotChunks(adapter as any, 'S1', P, MODEL, () => vec(), loader);
    const second = await embedSnapshotChunks(adapter as any, 'S1', P, MODEL, () => vec(), loader);
    expect(second.embeddingSetId).toBe(first.embeddingSetId);
    expect(count('embedding_set')).toBe(1);
  });

  it('B2: a vector whose size != dimensions*4 is rejected and nothing is persisted', async () => {
    await expect(embedSnapshotChunks(adapter as any, 'S1', P, MODEL, () => vec(3), loader)).rejects.toThrow(/EMBEDDING_DIMENSION_MISMATCH/);
    expect(count('embedding_set')).toBe(0);
  });

  it('B4: missing sourceLoader is an error, not silently empty bodies', async () => {
    await expect(ensureSnapshotChunks(adapter as any, 'S1', P)).rejects.toThrow(/SOURCE_LOADER_REQUIRED/);
    expect(count('code_chunk')).toBe(0);
  });

  it('B4: token_count reflects the real chunk (skeleton or body), never 0 for non-empty chunks', async () => {
    await ensureSnapshotChunks(adapter as any, 'S1', P, loader);
    const zero = count(`code_chunk WHERE token_count = 0`);
    expect(zero).toBe(0);
  });

  it('N5: relationships with NULL target do not put "null" into deps.calls', async () => {
    adapter.exec(`INSERT INTO symbol_relationship (id, project_id, snapshot_id, from_symbol_id, to_symbol_id, kind)
      VALUES ('r', '${P}', 'S1', 'm1', NULL, 'CALLS')`);
    await ensureSnapshotChunks(adapter as any, 'S1', P, loader);
    const rows = adapter.all<{ content: string }>(`SELECT content FROM code_chunk_fts`);
    expect(rows.some((r) => /calls:/.test(r.content))).toBe(false);
  });
});
