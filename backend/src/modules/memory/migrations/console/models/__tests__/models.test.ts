/** SA4E-479 — ConsoleError status table and strict zod schemas. */
import { describe, expect, it } from 'vitest';
import { ConsoleError, CONSOLE_ERROR_STATUS } from '../ConsoleError.js';
import { ApplyRequestSchema, BackupRecordSchema, MigrationIdSchema, PlanRequestSchema } from '../api-schemas.js';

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
