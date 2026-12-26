/**
 * SA4E-479 FEAT-003 — backup routes (FSD UC-06, TDD 8). Capability probe + newest record on
 * `GET /backup`; `POST /backup/trigger` runs `pg_dump -Fc` under the SAME job lock as migrations
 * (the committed JobRunner excludes the `backup` kind, so the trigger runs inside the request and
 * holds the lock for its duration — a migration apply while it runs gets JOB_RUNNING);
 * `POST /backup/record` verifies an operator-made file (regex + realpath confinement + size +
 * PGDMP magic + SHA-256) before recording it. Backup files are never served over HTTP.
 */
import { randomUUID } from 'node:crypto';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { ConsoleError } from '../../../modules/memory/migrations/console/models/ConsoleError.js';
import type { TargetInfo } from '../../../modules/memory/migrations/console/models/MigrationStatus.js';
import {
  BackupRecordSchema, BackupSummarySchema, PlanRequestSchema,
} from '../../../modules/memory/migrations/console/models/api-schemas.js';
import type { DumpConnection } from '../../../modules/memory/migrations/console/backup/BackupTrigger.js';
import type { ConsoleUser } from './migrations-auth.js';
import { auditActorOf } from './migrations-auth.js';
import { jsonBodyOrThrow, jsonResponse, parseOrThrow, validatedBody } from './migrations-errors.js';
import { postgresParams } from './migrations-context.js';
import { emptyBody } from './migrations-handlers-plan.js';
import type { MigrationConsoleServices } from './migrations-services.js';

/** `GET /backup` — capability + newest record for the current target. */
export async function getBackupResponse(svc: MigrationConsoleServices): Promise<Response> {
  const target = await svc.resolveTarget();
  return jsonResponse(validatedBody(BackupSummarySchema, await backupSummary(svc, target)));
}

/** Capability + newest record (shared by `GET /backup` and the list response). */
export async function backupSummary(
  svc: MigrationConsoleServices, target: TargetInfo,
): Promise<Record<string, unknown>> {
  const serverVersion = target.engine === 'postgresql' ? await pgServerVersion(svc.db) : null;
  const cap = await svc.backups.capability(serverVersion);
  const records = await svc.backupRepo.listFor(target.database, 1);
  return { canTrigger: cap.canTrigger, reason: cap.reason, latest: records[0] ?? null };
}

/** `SELECT version()` of the target (null on SQLite or when unreadable — the probe fails closed). */
async function pgServerVersion(db: DatabaseAdapter): Promise<string | null> {
  try {
    const row = await db.getAsync<{ v: string }>('SELECT version() AS v');
    return row?.v ?? null;
  } catch {
    return null;
  }
}

/**
 * `POST /backup/trigger` — PostgreSQL only; offloaded asynchronously to JobRunner (`kind: 'backup'`)
 * under the shared job lock so long dumps never hit HTTP/proxy timeouts (BR-05).
 */
export async function triggerBackupRoute(
  c: any, svc: MigrationConsoleServices, user: ConsoleUser,
): Promise<Response> {
  parseOrThrow(PlanRequestSchema, await emptyBody(c)); // the foundation's strict `{}` body schema
  const target = await svc.resolveTarget();
  if (target.engine !== 'postgresql') {
    throw new ConsoleError('TRIGGER_UNAVAILABLE', 'automatic backup is PostgreSQL-only: copy the SQLite file into the backup directory and record it');
  }
  const jobId = `backup-${randomUUID()}`;
  const actor = auditActorOf(user);
  await svc.runner.start({
    jobId,
    descriptor: { id: 'backup', cancellable: false },
    kind: 'backup',
    planHash: null,
    backupId: null,
    actor,
    open: (signal) => svc.openContext(target, {}, signal),
    runBackup: async (sink) => {
      sink.progress(0, 3);
      sink.log(`Step 1/3: Probing PostgreSQL server version for ${target.database}…`);
      const serverVersion = await pgServerVersion(svc.db) ?? '';
      sink.progress(1, 3);
      sink.log(`Step 2/3: Running pg_dump -Fc for ${target.database}…`);
      const rec = await svc.backups.trigger(user.userId, target, dumpConnection(), serverVersion);
      sink.progress(2, 3);
      sink.log(`Step 3/3: Recording backup ${rec.fileName} (${rec.backupId}) & audit entry…`);
      await svc.audit.record(actor, 'BACKUP_TRIGGER', {
        migrationId: 'backup', jobId, backupId: rec.backupId, impersonating: user.impersonating,
      });
      sink.progress(3, 3);
      sink.log(`Done: ${rec.fileName}`);
      return { changes: 1, cancelled: false, report: { backupId: rec.backupId, fileName: rec.fileName, sha256: rec.sha256 } };
    },
  });
  return jsonResponse({ jobId, status: 'queued' }, 202);
}

/** The fixed pg_dump connection parameters of the server's own database (never client input). */
function dumpConnection(): DumpConnection {
  const p = postgresParams();
  return { host: p.host, port: p.port, user: p.user, password: p.password, database: p.database };
}

/** `POST /backup/record` — verify the operator file (traversal-safe) and record it (422 on diff). */
export async function recordBackupRoute(
  c: any, svc: MigrationConsoleServices, user: ConsoleUser,
): Promise<Response> {
  const body = parseOrThrow(BackupRecordSchema, await jsonBodyOrThrow(c));
  const target = await svc.resolveTarget();
  const rec = await svc.backups.record(user.userId, target, {
    fileName: body.fileName, sha256: body.sha256, sizeBytes: body.sizeBytes, takenAt: body.takenAt,
    ...(body.note !== undefined ? { note: body.note } : {}),
  });
  await svc.audit.record(auditActorOf(user), 'BACKUP_RECORD', {
    migrationId: 'backup', backupId: rec.backupId, impersonating: user.impersonating,
  });
  return jsonResponse({ backupId: rec.backupId });
}