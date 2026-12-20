/**
 * SA4E-460 UT — the chunk CLI runner (PLAN / VERIFY / APPLY).
 *
 * The runner is exercised against a stub PostgreSQL client: the assertions
 * are about the TRANSACTION SHAPE (the DDL and the ledger row in ONE
 * transaction), the verdict and the exit codes — never about a real server.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { computeChunkSchemaChecksum } from '../ChunkSchemaLedger.js';
import { buildCanonicalVersion10Statements } from '../../010-add-knowledge-chunk-ddl.js';

const CHUNK_TABLES = [
  'knowledge_chunk', 'knowledge_chunk_vector', 'knowledge_quarantine', 'kb_schema_ledger',
];

let runChunkMode: (input: Record<string, unknown>) => Promise<{ exitCode: number }>;
let canonicalPostgresStatements: () => readonly string[];

beforeAll(async () => {
  const runner = await import('../../../../../../scripts/kb-chunk-store/lib/kb-chunk-runner.mjs');
  const schema = await import('../../../../../../scripts/kb-chunk-store/lib/kb-chunk-schema.mjs');
  runChunkMode = runner.runChunkMode as typeof runChunkMode;
  canonicalPostgresStatements = schema.canonicalPostgresStatements as typeof canonicalPostgresStatements;
});

describe('SA4E-460 UT — the chunk CLI runner (C2)', () => {
  it('UT-RUN-01: VERIFY succeeds when the live schema matches the ledger', async () => {
    const statements = canonicalPostgresStatements();
    const client = createStubClient({
      tables: CHUNK_TABLES,
      ledger: ledgerRow(computeChunkSchemaChecksum(statements)),
    });
    const result = await runChunkMode({
      mode: 'VERIFY', env: {}, client, measuredDatabase: 'sa4e_db_uat',
    });
    expect(result.exitCode).toBe(0);
  });

  it('UT-RUN-02: VERIFY fails (exit 1) when the ledger row is missing', async () => {
    const client = createStubClient({ tables: CHUNK_TABLES, ledger: null });
    await expect(runChunkMode({
      mode: 'VERIFY', env: {}, client, measuredDatabase: 'sa4e_db_uat',
    })).rejects.toMatchObject({ name: 'ChunkMigrationFailure', code: 'KB_CHUNK_SCHEMA_MISMATCH' });
  });

  it('UT-RUN-03: PLAN is read-only — it never writes', async () => {
    const client = createStubClient({ tables: [], ledger: null });
    const result = await runChunkMode({
      mode: 'PLAN', env: {}, client, measuredDatabase: 'sa4e_db_uat',
    });
    expect(result.exitCode).toBe(0);
    expect(client.calls.every((call) => !/^(BEGIN|COMMIT|INSERT|ALTER|CREATE)/i.test(call.sql.trim()))).toBe(true);
  });

  it('UT-RUN-04: APPLY writes the DDL and the ledger row in ONE transaction', async () => {
    const statements = canonicalPostgresStatements();
    const client = createStubClient({
      tables: CHUNK_TABLES,
      ledger: ledgerRow(computeChunkSchemaChecksum(statements)),
    });
    const result = await runChunkMode({
      mode: 'APPLY', env: { KB_CHUNK_ALLOW_WRITE: '1', KB_CHUNK_BACKUP_VERIFIED: '1' },
      client, measuredDatabase: 'sa4e_db_uat',
    });
    expect(result.exitCode).toBe(0);
    const kinds = client.calls.map((call) => call.sql.trim().split(/\s+/)[0].toUpperCase());
    expect(kinds[0]).toBe('BEGIN');
    expect(kinds).toContain('INSERT');
    const begin = kinds.indexOf('BEGIN');
    const insert = kinds.indexOf('INSERT');
    const commit = kinds.indexOf('COMMIT');
    expect(insert).toBeGreaterThan(begin);
    expect(commit).toBeGreaterThan(insert);
  });

  it('UT-RUN-05: the ledger INSERT carries the canonical checksum and the count', async () => {
    const statements = canonicalPostgresStatements();
    const client = createStubClient({
      tables: CHUNK_TABLES,
      ledger: ledgerRow(computeChunkSchemaChecksum(statements)),
    });
    await runChunkMode({
      mode: 'APPLY', env: { KB_CHUNK_ALLOW_WRITE: '1', KB_CHUNK_BACKUP_VERIFIED: '1' },
      client, measuredDatabase: 'sa4e_db_uat',
    });
    const insert = client.calls.find((call) => call.sql.includes('INSERT INTO kb_schema_ledger'));
    expect(insert).toBeDefined();
    const params = insert?.params ?? [];
    expect(params[0]).toBe(10);
    expect(params[1]).toBe('add_knowledge_chunk');
    expect(params[5]).toBe(statements.length);
    expect(params[6]).toBe(computeChunkSchemaChecksum(statements));
  });

  it('UT-RUN-06: a controlled import in the memory module ⇒ REFUSAL (exit 2, ZERO writes)', async () => {
    const client = createStubClient({ tables: [], ledger: null });
    await expect(runChunkMode({
      mode: 'APPLY', env: { KB_CHUNK_ALLOW_WRITE: '1', KB_CHUNK_BACKUP_VERIFIED: '1' },
      client, measuredDatabase: 'sa4e_db_uat',
      bootSources: [{
        file: 'dispatchers/crud-ingest.ts',
        source: "import { applyChunkMigration } from '../migrations/010-add-knowledge-chunk.js';",
      }],
    })).rejects.toMatchObject({ name: 'RefusalError', code: 'KB_CHUNK_BOOT_AUTO_APPLY_DETECTED' });
    expect(client.calls.every((call) => !/^(BEGIN|COMMIT|INSERT|ALTER|CREATE|ROLLBACK)/i.test(call.sql.trim()))).toBe(true);
  });

  it('UT-RUN-07: the refusal happens in EVERY mode (the plan never lies)', async () => {
    const client = createStubClient({ tables: [], ledger: null });
    await expect(runChunkMode({
      mode: 'PLAN', env: {}, client, measuredDatabase: 'sa4e_db_uat',
      bootSources: [{
        file: 'memory-db-bootstrap.ts',
        source: "import { migrate009PendingTaskBacklog } from './migrations/009-pending-task-backlog.js';",
      }],
    })).rejects.toMatchObject({ name: 'RefusalError', code: 'KB_CHUNK_BOOT_AUTO_APPLY_DETECTED' });
  });
});

/** A ledger row as the driver returns it. */
function ledgerRow(checksum: string) {
  return {
    version: 10, name: 'add_knowledge_chunk', applied_at: '2026-12-18T00:00:00.000Z',
    applied_by: 'chunk-cli', backup_ref: 'verified-backup', statement_count: 1, checksum,
  };
}

/** A stub PostgreSQL client that records every statement. */
function createStubClient({ tables, ledger }: { tables: string[]; ledger: ReturnType<typeof ledgerRow> | null }) {
  const calls: { sql: string; params?: unknown[] }[] = [];
  return {
    calls,
    async query(sql: string, params?: unknown[]) {
      calls.push({ sql, params });
      if (sql.includes('information_schema.tables')) {
        return { rows: tables.includes(String(params?.[0])) ? [{ ok: 1 }] : [] };
      }
      if (sql.includes('FROM kb_schema_ledger')) {
        // SA4E-461: the stub is VERSION-AWARE like the real DB — the ledger
        // SELECT is `WHERE version = $1`, so a row of another version is
        // never returned (the version-20 reconciler check reads version 20).
        const requested = Number(params?.[0]);
        const match = ledger && ledger.version === requested ? [ledger] : [];
        return { rows: match };
      }
      return { rows: [], rowCount: 0 };
    },
    async end() { /* the stub owns no socket */ },
  };
}
