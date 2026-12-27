/**
 * SA4E-479 FEAT-003 — backup routes (FSD UC-06, TDD 8): capability probe, async `pg_dump -Fc`
 * trigger under the shared job lock, record verification, hash helper, and stale-record delete.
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
  const records = await svc.backupRepo.listFor(target.database, 10);
  return {
    canTrigger: cap.canTrigger,
    reason: cap.reason,
    latest: records[0] ?? null,
    backupDir: svc.backups.dir,
    history: records,
    availableFiles: svc.backups.listFiles(20),
  };
}

/** Format byte counts for human-readable job logs. */
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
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

/** Best-effort table count and database size used to estimate live `pg_dump` progress. */
async function pgDumpStats(db: DatabaseAdapter): Promise<{ tables: number; sizeBytes: number }> {
  try {
    const t = await db.getAsync<{ c: number | string }>(
      "SELECT count(*)::int AS c FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'",
    );
    const s = await db.getAsync<{ b: number | string }>('SELECT pg_database_size(current_database())::bigint AS b');
    return { tables: Number(t?.c ?? 0), sizeBytes: Number(s?.b ?? 0) };
  } catch {
    return { tables: 0, sizeBytes: 0 };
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
      const startedAt = Date.now();
      sink.log(`Step 1/3: Probing PostgreSQL server version for ${target.database}…`);
      sink.progress(0, 100);
      const serverVersion = await pgServerVersion(svc.db) ?? '';
      const stats = await pgDumpStats(svc.db);
      const shortVer = serverVersion ? serverVersion.split(',')[0].trim() : 'unknown version';
      sink.log(`Step 1/3 done: ${shortVer}${stats.tables ? ` · ${stats.tables} tables` : ''}${stats.sizeBytes ? ` · ~${formatBytes(stats.sizeBytes)}` : ''}`);
      sink.log(`Step 2/3: Running pg_dump -Fc -v for ${target.database}…`);
      sink.progress(5, 100);

      let tablesDone = 0;
      let currentTable = '';
      let writtenBytes = 0;
      let lastPct = 5;
      const computePct = (): number => {
        if (stats.tables > 0 && tablesDone > 0) return Math.min(90, 5 + Math.round((Math.min(tablesDone, stats.tables) / stats.tables) * 85));
        if (stats.sizeBytes > 0 && writtenBytes > 0) return Math.min(90, 5 + Math.round(Math.min(0.95, writtenBytes / stats.sizeBytes) * 85));
        return lastPct;
      };
      const emitStatus = (label: string) => {
        const pct = Math.max(lastPct, computePct());
        lastPct = pct;
        const elapsed = Math.round((Date.now() - startedAt) / 1000);
        const parts = [label];
        if (stats.tables > 0 && tablesDone > 0) parts.push(`${tablesDone}/${stats.tables} tables`);
        if (writtenBytes > 0) parts.push(`${formatBytes(writtenBytes)} written`);
        parts.push(`${elapsed}s`);
        sink.log(`Step 2/3: ${parts.join(' · ')}`);
        sink.progress(pct, 100);
      };

      const rec = await svc.backups.trigger(user.userId, target, dumpConnection(), serverVersion, (ev) => {
        if (ev.type === 'line') {
          const m = ev.line.match(/dumping contents of table "([^"]+)"/i);
          if (m) {
            tablesDone += 1;
            currentTable = m[1];
            emitStatus(`dumping ${currentTable}`);
          } else if (/^pg_dump:\s+(reading|saving|creating)/i.test(ev.line)) {
            emitStatus(ev.line.replace(/^pg_dump:\s*/i, ''));
          }
        } else if (ev.type === 'bytes' && ev.bytes !== writtenBytes) {
          writtenBytes = ev.bytes;
          emitStatus(currentTable ? `dumping ${currentTable}` : 'writing archive');
        }
      });

      sink.log(`Step 3/3: Recording backup ${rec.fileName} (${formatBytes(rec.sizeBytes)}) & audit entry…`);
      sink.progress(92, 100);
      await svc.audit.record(actor, 'BACKUP_TRIGGER', {
        migrationId: 'backup', jobId, backupId: rec.backupId, impersonating: user.impersonating,
      });
      sink.log(`Done: ${rec.fileName} (${formatBytes(rec.sizeBytes)}, sha256 ${rec.sha256.slice(0, 12)}…)`);
      sink.progress(100, 100);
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

/** `POST /backup/hash` — compute streaming SHA-256 for an existing file in the backup directory. */
export async function hashBackupFileRoute(c: any, svc: MigrationConsoleServices): Promise<Response> {
  const body = (await jsonBodyOrThrow(c)) as { fileName?: unknown };
  const fileName = typeof body?.fileName === 'string' ? body.fileName.trim() : '';
  if (!fileName) throw new ConsoleError('VALIDATION_FAILED', 'fileName is required');
  return jsonResponse(await svc.backups.hashFile(fileName));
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

/** `DELETE /backup/:backupId` — remove a stale backup record from `migration_backups`. */
export async function deleteBackupRoute(c: any, svc: MigrationConsoleServices, user: ConsoleUser): Promise<Response> {
  const backupId = String(c.req.param('backupId') ?? '').trim();
  if (!backupId) throw new ConsoleError('VALIDATION_FAILED', 'backupId is required');
  const removed = await svc.backupRepo.delete(backupId);
  if (!removed) throw new ConsoleError('NOT_FOUND', `backup record ${backupId} not found`);
  await svc.audit.record(auditActorOf(user), 'BACKUP_DELETE', {
    migrationId: 'backup', backupId, impersonating: user.impersonating,
  });
  return jsonResponse({ deleted: true, backupId });
}