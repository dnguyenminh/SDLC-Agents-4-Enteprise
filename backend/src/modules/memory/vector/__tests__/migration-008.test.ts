/**
 * The 008 migration — SA4E-467 unit tests (TDD §13.6 / §4.3 / §4.8.2.1).
 *
 * The version gate is the fail-safe: an engine without a usable pgvector must
 * abort BEFORE the first DDL, so the schema is never left half-migrated.
 */
import { describe, it, expect, vi } from 'vitest';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import {
  compareSemver,
  KbVectorMigrationError,
  MIGRATE_008_ANN_INDEX_STATEMENTS,
  MIGRATE_008_STATEMENTS,
  migrate008KbVectorAnn,
  MIN_PG_MAJOR,
  MIN_PGVECTOR,
  parsePgMajor,
  PGVECTOR_ERRORS,
} from '../../migrations/008-kb-vector-ann.js';

/** A fake adapter with a scripted answer per query. */
function fakeAdapter(options: {
  engine?: 'sqlite' | 'postgresql';
  version?: string;
  database?: string;
  extversion?: string;
}) {
  const executed: string[] = [];
  const adapter = {
    getEngine: () => options.engine ?? 'postgresql',
    getAsync: vi.fn(async (sql: string) => {
      if (sql.includes('version()')) return { version: options.version ?? 'PostgreSQL 16.13' };
      if (sql.includes('current_database()')) return { db: options.database ?? 'sa4e_db_uat' };
      if (sql.includes('pg_extension')) return options.extversion
        ? { extversion: options.extversion } : undefined;
      return undefined;
    }),
    runAsync: vi.fn(async (sql: string) => {
      executed.push(sql);
      return { changes: 0, lastInsertRowid: 0 };
    }),
    allAsync: vi.fn(async () => []),
    execAsync: vi.fn(async () => undefined),
    transactionAsync: vi.fn(async (fn: () => Promise<unknown>) => fn()),
  } as unknown as DatabaseAdapter;
  return { adapter, executed };
}

describe('SA4E-467 the 008 version helpers', () => {
  it('parses the PostgreSQL major version', () => {
    expect(parsePgMajor('PostgreSQL 16.13 (Debian 16.13-1) on x86_64')).toBe(16);
    expect(parsePgMajor('not a version')).toBe(0);
  });

  it('compares semantic versions', () => {
    expect(compareSemver('0.8.2', '0.5.0')).toBeGreaterThan(0);
    expect(compareSemver('0.5.0', '0.5.0')).toBe(0);
    expect(compareSemver('0.4.9', '0.5.0')).toBeLessThan(0);
  });
});

describe('SA4E-467 the 008 version gate', () => {
  it('G-6 — aborts with KB_VECTOR_EXTENSION_MISSING and ZERO writes when the extension is missing', async () => {
    const { adapter, executed } = fakeAdapter({ extversion: undefined });
    await expect(migrate008KbVectorAnn(adapter, { createExtensionIfMissing: false }))
      .rejects.toMatchObject({ code: PGVECTOR_ERRORS.EXTENSION_MISSING });
    expect(executed).toHaveLength(0);
  });

  it('G-6 — the DEFAULT (startup ensure) never creates the extension', async () => {
    const { adapter, executed } = fakeAdapter({ extversion: undefined });
    await expect(migrate008KbVectorAnn(adapter))
      .rejects.toMatchObject({ code: PGVECTOR_ERRORS.EXTENSION_MISSING });
    expect(executed.join('\n')).not.toContain('CREATE EXTENSION');
  });

  it('G-6 — the explicit creation path keeps KB_VECTOR_NO_PGVECTOR', async () => {
    const { adapter, executed } = fakeAdapter({ extversion: undefined });
    await expect(migrate008KbVectorAnn(adapter, { createExtensionIfMissing: true }))
      .rejects.toMatchObject({ code: PGVECTOR_ERRORS.NO_PGVECTOR });
    expect(executed.join('\n')).toContain('CREATE EXTENSION');
  });

  it('aborts with KB_VECTOR_PGVECTOR_TOO_OLD and ZERO writes below 0.5.0', async () => {
    const { adapter, executed } = fakeAdapter({ extversion: '0.4.9' });
    await expect(migrate008KbVectorAnn(adapter))
      .rejects.toMatchObject({ code: PGVECTOR_ERRORS.PGVECTOR_TOO_OLD });
    expect(executed).toHaveLength(0);
  });

  it('aborts with KB_VECTOR_UNSUPPORTED_PG_VERSION and ZERO writes below PG 12', async () => {
    const { adapter, executed } = fakeAdapter({ version: 'PostgreSQL 11.22', extversion: '0.8.2' });
    await expect(migrate008KbVectorAnn(adapter))
      .rejects.toMatchObject({ code: PGVECTOR_ERRORS.UNSUPPORTED_PG_VERSION });
    expect(executed).toHaveLength(0);
  });

  it('refuses a non-PostgreSQL engine', async () => {
    const { adapter, executed } = fakeAdapter({ engine: 'sqlite' });
    await expect(migrate008KbVectorAnn(adapter)).rejects.toBeInstanceOf(KbVectorMigrationError);
    expect(executed).toHaveLength(0);
  });
});

describe('SA4E-467 the 008 DDL', () => {
  it('runs every statement (the ANN index is deferred — M12)', async () => {
    const { adapter, executed } = fakeAdapter({ extversion: '0.8.2' });
    const info = await migrate008KbVectorAnn(adapter, { buildAnnIndex: false });
    expect(executed).toHaveLength(MIGRATE_008_STATEMENTS.length);
    expect(info.pgvectorVersion).toBe('0.8.2');
    expect(info.database).toBe('sa4e_db_uat');
  });

  it('defers the ANN index until the backfill is done (M12, TDD §4.3 N6)', async () => {
    const { adapter, executed } = fakeAdapter({ extversion: '0.8.2' });
    await migrate008KbVectorAnn(adapter, { buildAnnIndex: false });
    const all = executed.join('\n');
    expect(all).not.toContain('hnsw');
    expect(all).not.toContain('ivfflat');
  });

  it('builds the ANN index + ANALYZE on demand (the deferred step 4)', async () => {
    const { adapter, executed } = fakeAdapter({ extversion: '0.8.2' });
    await migrate008KbVectorAnn(adapter, { buildAnnIndex: true });
    const all = executed.join('\n');
    expect(all).toContain('hnsw');
    expect(executed[executed.length - 1]).toBe('ANALYZE knowledge_vectors');
  });

  it('is idempotent (every statement is IF NOT EXISTS / ADD COLUMN IF NOT EXISTS)', () => {
    for (const sql of MIGRATE_008_STATEMENTS) {
      expect(sql).toMatch(/IF NOT EXISTS/);
    }
  });

  it('creates the UNIQUE index on entry_id (the ON CONFLICT prerequisite)', () => {
    const unique = MIGRATE_008_STATEMENTS.find((s) => s.includes('UNIQUE INDEX'));
    expect(unique).toBeDefined();
    expect(unique).toContain('idx_kv_entry_uidx');
    expect(unique).toContain('(entry_id)');
  });

  it('creates the HNSW index with the cosine opclass and the TDD parameters', () => {
    const hnsw = MIGRATE_008_ANN_INDEX_STATEMENTS.find((s) => s.includes('hnsw'));
    expect(hnsw).toBeDefined();
    expect(hnsw).toContain('vector_cosine_ops');
    expect(hnsw).toContain('m = 16');
    expect(hnsw).toContain('ef_construction = 64');
  });

  it('adds the embedding column as vector(384) and the 7 provenance columns', () => {
    const all = MIGRATE_008_STATEMENTS.join('\n');
    expect(all).toContain('ADD COLUMN IF NOT EXISTS embedding vector(384)');
    for (const column of ['content_hash', 'source', 'backend_kind', 'needs_reindex',
      'provenance_source', 'provenance_confidence', 'embedded_at']) {
      expect(all).toContain(`ADD COLUMN IF NOT EXISTS ${column}`);
    }
  });

  it('never uses CREATE INDEX CONCURRENTLY (it is forbidden by the TDD)', () => {
    expect(MIGRATE_008_STATEMENTS.join('\n')).not.toContain('CONCURRENTLY');
  });

  it('uses the documented minimum versions', () => {
    expect(MIN_PG_MAJOR).toBe(12);
    expect(MIN_PGVECTOR).toBe('0.5.0');
  });
});
