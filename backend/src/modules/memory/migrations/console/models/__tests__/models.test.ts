/** SA4E-479 — ConsoleError status table and strict zod schemas. */
import { describe, expect, it } from 'vitest';
import { ConsoleError, CONSOLE_ERROR_STATUS } from '../ConsoleError.js';
import {
  ApplyRequestSchema, BackupRecordSchema, JobsStatusSchema, ListResponseSchema,
  MigrationIdSchema, PlanRequestSchema, SchemaStatusSchema,
} from '../api-schemas.js';

const HASH = 'a'.repeat(64);
const UUID = '123e4567-e89b-42d3-a456-426614174000';

describe('ConsoleError', () => {
  it('maps codes to the documented HTTP status', () => {
    expect(new ConsoleError('PLAN_EXPIRED', 'x').status).toBe(409);
    expect(new ConsoleError('BACKUP_REQUIRED', 'x').status).toBe(412);
    expect(new ConsoleError('PROD_UI_DISABLED', 'x').status).toBe(403);
    expect(new ConsoleError('TARGET_UNKNOWN', 'x').status).toBe(503);
    expect(new ConsoleError('KB_CHUNK_PROD_NOT_ALLOWED', 'x').status).toBe(403);
    expect(Object.keys(CONSOLE_ERROR_STATUS)).toContain('AUDIT_FAILED');
  });

  it('serialises to {error, message, details}', () => {
    expect(new ConsoleError('JOB_RUNNING', 'busy', { a: 1 }).toBody())
      .toEqual({ error: 'JOB_RUNNING', message: 'busy', details: { a: 1 } });
  });
});

describe('api schemas', () => {
  it('apply request is strict and validates hash shape', () => {
    expect(ApplyRequestSchema.safeParse({ planId: UUID, planHash: HASH }).success).toBe(true);
    expect(ApplyRequestSchema.safeParse({ planId: UUID, planHash: HASH, sql: 'drop' }).success).toBe(false);
    expect(ApplyRequestSchema.safeParse({ planId: UUID, planHash: 'zz' }).success).toBe(false);
  });

  it('backup record takes a fileName, never a path', () => {
    const ok = { fileName: 'dump-1.pgdump', sha256: HASH, sizeBytes: 10, takenAt: new Date().toISOString() };
    expect(BackupRecordSchema.safeParse(ok).success).toBe(true);
    expect(BackupRecordSchema.safeParse({ ...ok, fileName: '../etc/passwd' }).success).toBe(false);
    expect(BackupRecordSchema.safeParse({ ...ok, fileName: 'a/b' }).success).toBe(false);
    expect(BackupRecordSchema.safeParse({ ...ok, path: '/x' }).success).toBe(false);
  });

  it('plan request is an empty strict object; ids come from the enum', () => {
    expect(PlanRequestSchema.safeParse({}).success).toBe(true);
    expect(PlanRequestSchema.safeParse({ x: 1 }).success).toBe(false);
    expect(MigrationIdSchema.safeParse('m009-backlog-schema').success).toBe(true);
    expect(MigrationIdSchema.safeParse('m009; DROP').success).toBe(false);
  });
});

describe('ListResponseSchema — schema status + jobs partitions (Delta 3)', () => {
  const schema = {
    hybridChunkSchemaMissing: true,
    missing: ['knowledge_chunk'],
    ledgerVersions: [10, 20],
    consoleTables: { migration_jobs: true, migration_backups: false },
    generationTables: { generation_citations: false, generation_jobs: true },
  };
  const job = (state: string, endedAt: string | null) => ({
    id: 'j1', migrationId: 'm009-backlog-schema', state,
    progress: { done: null, total: null },
    startedAt: '2026-01-01T00:00:00Z', endedAt, logTail: [],
  });
  const jobs = { active: [job('running', null)], recent: [job('succeeded', '2026-01-01T00:10:00Z')] };
  const base = {
    target: { database: 'sa4e_db', engine: 'sqlite', pgvector: null, isProduction: false },
    setting: { allowUiProdMigrations: false },
    migrations: [],
  };

  it('accepts a full list response with schema + jobs', () => {
    expect(ListResponseSchema.safeParse({ ...base, schema, jobs }).success).toBe(true);
  });

  it('schema + jobs stay optional — the previous shape still parses', () => {
    expect(ListResponseSchema.safeParse(base).success).toBe(true);
    expect(ListResponseSchema.safeParse({ ...base, schema }).success).toBe(true);
    expect(ListResponseSchema.safeParse({ ...base, jobs }).success).toBe(true);
  });

  it('rejects unknown fields inside the schema status (strict, nested)', () => {
    expect(SchemaStatusSchema.safeParse({ ...schema, extra: 1 }).success).toBe(false);
    expect(SchemaStatusSchema.safeParse({
      ...schema, consoleTables: { ...schema.consoleTables, x: true },
    }).success).toBe(false);
  });

  it('rejects invalid ledger versions and unknown job states', () => {
    expect(SchemaStatusSchema.safeParse({ ...schema, ledgerVersions: [1.5] }).success).toBe(false);
    expect(JobsStatusSchema.safeParse({ active: [], recent: [job('exploded', null)] }).success).toBe(false);
    expect(JobsStatusSchema.safeParse({ active: [], extra: [] }).success).toBe(false);
  });

  it('requires every schema-status field', () => {
    const { hybridChunkSchemaMissing, ...partial } = schema;
    expect(SchemaStatusSchema.safeParse(partial).success).toBe(false);
    expect(SchemaStatusSchema.safeParse(schema).success).toBe(true);
  });
});
