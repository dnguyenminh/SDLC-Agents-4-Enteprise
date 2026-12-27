/**
 * SA4E-479 — zod schemas of the Migrations API (TDD 6.2). All `.strict()`, all top-level exports.
 * Responses are validated before sending so a sanitiser bug cannot leak extra fields.
 */
import { z } from 'zod';
import { MIGRATION_IDS } from './MigrationDescriptor.js';
import { JOB_STATES } from './JobRecord.js';
import { MIGRATION_STATUSES } from './MigrationStatus.js';

const Sha256 = z.string().regex(/^[a-f0-9]{64}$/);

export const MigrationIdSchema = z.enum(MIGRATION_IDS);
export const PlanRequestSchema = z.object({}).strict();
export const VerifyRequestSchema = z.object({}).strict();

export const ApplyRequestSchema = z.object({
  planId: z.string().uuid(),
  planHash: Sha256,
  confirmDatabase: z.string().min(1).max(63).optional(),
  backupId: z.string().uuid().optional(),
}).strict();

/** The client sends a file NAME inside the backup directory, never a path. */
export const BackupRecordSchema = z.object({
  fileName: z.string().min(1).max(200).regex(/^[A-Za-z0-9._-]+$/),
  sha256: Sha256,
  sizeBytes: z.number().int().positive(),
  takenAt: z.string().datetime(),
  note: z.string().max(200).optional(),
}).strict();

export const PlanResponseSchema = z.object({
  planId: z.string().uuid(),
  planHash: Sha256,
  expiresAt: z.string().datetime(),
  effects: z.array(z.string()),
  sql: z.array(z.string()),
  rowCounts: z.record(z.string(), z.number()),
  warnings: z.array(z.string()),
}).strict();

export const JobResponseSchema = z.object({
  id: z.string(),
  migrationId: z.string(),
  state: z.enum(JOB_STATES),
  progress: z.object({ done: z.number().nullable(), total: z.number().nullable() }).strict(),
  startedAt: z.string().nullable(),
  endedAt: z.string().nullable(),
  logTail: z.array(z.string()),
}).strict();

/** Wire mirror of `models/ChunkSchemaStatus.ts` (Delta 1). */
export const SchemaStatusSchema = z.object({
  hybridChunkSchemaMissing: z.boolean(),
  missing: z.array(z.string()),
  ledgerVersions: z.array(z.number().int()),
  consoleTables: z.object({
    migration_jobs: z.boolean(),
    migration_backups: z.boolean(),
  }).strict(),
  generationTables: z.object({
    generation_citations: z.boolean(),
    generation_jobs: z.boolean(),
  }).strict(),
}).strict();

/** The active/recent job partitions (Delta 2), reusing JobResponseSchema. */
export const JobsStatusSchema = z.object({
  active: z.array(JobResponseSchema),
  recent: z.array(JobResponseSchema),
}).strict();

const ListRowSchema = z.object({
  id: MigrationIdSchema,
  story: z.string(),
  description: z.string(),
  status: z.enum(MIGRATION_STATUSES),
  appliedAt: z.string().nullable(),
  prerequisites: z.array(MigrationIdSchema),
  risk: z.string(),
  engines: z.array(z.enum(['sqlite', 'postgresql'])),
  rollback: z.boolean(),
  actions: z.array(z.string()),
}).strict();

/**
 * SA4E-479 FEAT-003 (additive): one backup record as the console shows it (response side — the
 * request schema `BackupRecordSchema` carries only the client-supplied fields).
 */
export const BackupRecordViewSchema = z.object({
  backupId: z.string(),
  databaseName: z.string(),
  fileName: z.string(),
  sha256: Sha256,
  sizeBytes: z.number().int().positive(),
  takenAt: z.string().datetime(),
  recordedBy: z.string(),
  mode: z.enum(['triggered', 'recorded']),
  note: z.string().optional(),
}).strict();

/**
 * SA4E-479 FEAT-003 (additive): backup capability + newest record — the `backup` field of the
 * list response (FSD section 6) and the whole `GET /backup` response (TDD 6.3).
 */
export const BackupFileInfoSchema = z.object({
  fileName: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  modifiedAt: z.string(),
}).strict();

export const BackupSummarySchema = z.object({
  canTrigger: z.boolean(),
  reason: z.string().nullable(),
  latest: BackupRecordViewSchema.nullable(),
  backupDir: z.string().optional(),
  history: z.array(BackupRecordViewSchema).optional(),
  availableFiles: z.array(BackupFileInfoSchema).optional(),
}).strict();

export const ListResponseSchema = z.object({
  target: z.object({
    database: z.string(),
    engine: z.enum(['sqlite', 'postgresql']),
    pgvector: z.string().nullable(),
    isProduction: z.boolean(),
  }).strict(),
  setting: z.object({ allowUiProdMigrations: z.boolean() }).strict(),
  migrations: z.array(ListRowSchema),
  auditPending: z.boolean().optional(),
  /** Optional read-only extras (SA4E-479 Delta 1 + 2). */
  schema: SchemaStatusSchema.optional(),
  jobs: JobsStatusSchema.optional(),
  /** SA4E-479 FEAT-003 (additive): backup panel data (FSD section 6 `backup:{...}`). */
  backup: BackupSummarySchema.optional(),
  /** SA4E-479 FEAT-003 (additive): the in-flight job, so a page reload resumes progress (TDD 10). */
  activeJob: JobResponseSchema.nullable().optional(),
}).strict();
