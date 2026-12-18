/**
 * SA4E-460 UT — the prerequisite guard of the controlled chunk migration.
 *
 * The controlled apply of version 010 requires the controlled version 009
 * (its backlog columns on `pending_tasks`) and the pgvector extension. A
 * missing prerequisite is a ZERO-WRITE refusal (exit code 2).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import {
  MIGRATION_009_COLUMNS, checkPrerequisites, missingMigration009Columns,
} from '../cli-prerequisites.js';

let preflightChunk: (conn: unknown, env: Record<string, string | undefined>, opts: { requireWrite: boolean }) => Promise<unknown>;

beforeAll(async () => {
  const db = await import('../../../../../../scripts/kb-chunk-store/lib/kb-chunk-db.mjs');
  preflightChunk = db.preflightChunk as typeof preflightChunk;
});

/** A stub PostgreSQL client — the probes are READ ONLY. */
function createStubClient({ columns, vector }: { columns: string[]; vector: boolean }) {
  const calls: { sql: string; params?: unknown[] }[] = [];
  return {
    calls,
    async query(sql: string, params?: unknown[]) {
      calls.push({ sql, params });
      if (sql.includes('information_schema.columns')) {
        return { rows: columns.map((column) => ({ column_name: column })) };
      }
      if (sql.includes('pg_extension')) {
        return { rows: vector ? [{ ok: 1 }] : [] };
      }
      return { rows: [] };
    },
    async end() { /* the stub owns no socket */ },
  };
}

/** The connection of the pre-flight. */
function connection(client: unknown) {
  return {
    client, measuredDatabase: 'sa4e_db_uat', pgVersion: 'PostgreSQL 16', source: 'stub',
  };
}

describe('SA4E-460 UT — the prerequisite guard (C2)', () => {
  it('UT-PRE-01: the guard passes when 009 and pgvector are present', () => {
    const guard = checkPrerequisites([...MIGRATION_009_COLUMNS], true);
    expect(guard.ok).toBe(true);
    expect(guard.code).toBeNull();
  });

  it('UT-PRE-02: a missing column of 009 ⇒ KB_CHUNK_PREREQUISITE_MISSING', () => {
    const guard = checkPrerequisites(['content_hash'], true);
    expect(guard.ok).toBe(false);
    expect(guard.code).toBe('KB_CHUNK_PREREQUISITE_MISSING');
    expect(guard.reason).toContain('next_attempt_at');
  });

  it('UT-PRE-03: a missing pgvector extension ⇒ KB_CHUNK_PREREQUISITE_MISSING', () => {
    const guard = checkPrerequisites([...MIGRATION_009_COLUMNS], false);
    expect(guard.ok).toBe(false);
    expect(guard.code).toBe('KB_CHUNK_PREREQUISITE_MISSING');
  });

  it('UT-PRE-04: the missing columns of 009 are listed', () => {
    expect(missingMigration009Columns([...MIGRATION_009_COLUMNS])).toEqual([]);
    expect(missingMigration009Columns([])).toEqual([...MIGRATION_009_COLUMNS]);
  });

  it('UT-PRE-05: the pre-flight REFUSES when 009 is absent (ZERO writes)', async () => {
    const client = createStubClient({ columns: ['id'], vector: true });
    await expect(preflightChunk(connection(client), {}, { requireWrite: false }))
      .rejects.toMatchObject({ name: 'RefusalError', code: 'KB_CHUNK_PREREQUISITE_MISSING' });
    expect(client.calls.every((call) => !/^(BEGIN|COMMIT|INSERT|ALTER|CREATE|ROLLBACK)/i.test(call.sql.trim()))).toBe(true);
  });

  it('UT-PRE-06: the pre-flight REFUSES when pgvector is absent (ZERO writes)', async () => {
    const client = createStubClient({ columns: [...MIGRATION_009_COLUMNS], vector: false });
    await expect(preflightChunk(connection(client), {}, { requireWrite: false }))
      .rejects.toMatchObject({ name: 'RefusalError', code: 'KB_CHUNK_PREREQUISITE_MISSING' });
    expect(client.calls.every((call) => !/^(BEGIN|COMMIT|INSERT|ALTER|CREATE|ROLLBACK)/i.test(call.sql.trim()))).toBe(true);
  });

  it('UT-PRE-07: the pre-flight PASSES when both prerequisites are present', async () => {
    const client = createStubClient({ columns: [...MIGRATION_009_COLUMNS], vector: true });
    const result = await preflightChunk(connection(client), {}, { requireWrite: false });
    expect(result).toMatchObject({ database: 'sa4e_db_uat', target: 'sa4e_db_uat' });
  });
});
