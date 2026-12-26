/**
 * SA4E-479 — BackupService: capability, trigger and record of backups, and the guard-check-11
 * verification used at apply time (TDD 4, 8): record for this database, under 24 h old, and the
 * file checksum re-verified (a file replaced after recording is refused).
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { ConsoleError } from '../models/ConsoleError.js';
import type { BackupRecord } from '../models/BackupRecord.js';
import type { TargetInfo } from '../models/MigrationStatus.js';
import { DEFAULT_KEEP, DUMP_RE, pruneBackups } from './backup-archive.mjs';
import { resolveBackupFile, sha256File } from './backup-file.js';
import type { BackupCapability, BackupCapabilityResult } from './BackupCapability.js';
import { verifyBackupFile, type BackupClaim } from './BackupRecorder.js';
import type { BackupRepository } from './BackupRepository.js';
import { triggerBackup, type DumpConnection, type DumpProgressHandler, type DumpRunner } from './BackupTrigger.js';

/** Metadata for a file already sitting in the server backup directory. */
export interface BackupFileInfo {
  readonly fileName: string;
  readonly sizeBytes: number;
  readonly modifiedAt: string;
}

/** Validity of a backup for an apply (TDD 4 check 11). */
export const BACKUP_VALIDITY_MS = 24 * 60 * 60 * 1000;

/** Dependencies of the service. */
export interface BackupServiceDeps {
  readonly repo: BackupRepository;
  readonly capability: BackupCapability;
  /** Absolute backup directory (MIGRATION_BACKUP_DIR or backend/backups). */
  readonly dir: string;
  readonly runDump?: DumpRunner;
  readonly now?: () => number;
}

/** Backup facade for the routes and the guard chain. */
export class BackupService {
  constructor(private readonly deps: BackupServiceDeps) {}

  /** Absolute backup directory configured on this server. */
  get dir(): string {
    return this.deps.dir;
  }

  /** Lists existing archive files in the server backup directory (newest first). */
  listFiles(limit = 20): BackupFileInfo[] {
    try {
      return fs.readdirSync(this.deps.dir)
        .filter((f) => /\.(dump|db|sqlite)$/i.test(f))
        .map((fileName) => {
          const st = fs.statSync(path.join(this.deps.dir, fileName));
          return { fileName, sizeBytes: st.size, modifiedAt: st.mtime.toISOString(), m: st.mtimeMs };
        })
        .sort((a, b) => b.m - a.m)
        .slice(0, limit)
        .map(({ fileName, sizeBytes, modifiedAt }) => ({ fileName, sizeBytes, modifiedAt }));
    } catch {
      return [];
    }
  }

  /** Can the server trigger a dump? */
  capability(serverVersion: string | null): Promise<BackupCapabilityResult> {
    return this.deps.capability.probe(serverVersion);
  }

  /** Compute streaming SHA-256 + metadata for a file inside the backup dir (traversal-safe). */
  async hashFile(fileName: string): Promise<{ fileName: string; sha256: string; sizeBytes: number; takenAt: string }> {
    const file = resolveBackupFile(this.deps.dir, fileName);
    const st = fs.statSync(file);
    const sha256 = await sha256File(file);
    return { fileName, sha256, sizeBytes: st.size, takenAt: st.mtime.toISOString() };
  }

  /** Trigger a dump and record it (`triggered`). @throws ConsoleError TRIGGER_UNAVAILABLE */
  async trigger(
    userId: string,
    target: TargetInfo,
    conn: DumpConnection,
    serverVersion: string,
    onProgress?: DumpProgressHandler,
  ): Promise<BackupRecord> {
    const cap = await this.capability(serverVersion);
    if (!cap.canTrigger) throw new ConsoleError('TRIGGER_UNAVAILABLE', cap.reason ?? 'pg_dump is not usable');
    const made = await triggerBackup(conn, this.deps.dir, this.deps.runDump, process.env, onProgress);
    const saved = await this.save({ ...made, databaseName: target.database, recordedBy: userId, mode: 'triggered' });
    // SA4E-459: automatic backup retention — keep only the newest DEFAULT_KEEP dumps.
    try { pruneBackups(this.deps.dir, DUMP_RE, DEFAULT_KEEP); } catch { /* best effort */ }
    return saved;
  }

  /** Verify and record an operator-made backup (`recorded`). @throws ConsoleError CHECKSUM_MISMATCH | VALIDATION_FAILED */
  async record(userId: string, target: TargetInfo, claim: BackupClaim & { takenAt: string; note?: string }): Promise<BackupRecord> {
    await verifyBackupFile(this.deps.dir, claim, target.engine);
    return this.save({ ...claim, sha256: claim.sha256.toLowerCase(), databaseName: target.database, recordedBy: userId, mode: 'recorded' });
  }

  /** Guard check 11. @throws ConsoleError BACKUP_REQUIRED */
  async verifyForApply(backupId: string | undefined, database: string, engine: TargetInfo['engine']): Promise<BackupRecord> {
    const rec = backupId ? await this.deps.repo.get(backupId) : null;
    if (!rec || rec.databaseName !== database) throw new ConsoleError('BACKUP_REQUIRED', 'a backup of this database must be recorded first');
    const age = (this.deps.now ?? Date.now)() - Date.parse(rec.takenAt);
    if (!(age >= 0 && age < BACKUP_VALIDITY_MS)) throw new ConsoleError('BACKUP_REQUIRED', 'the backup is older than 24 hours');
    try {
      await verifyBackupFile(this.deps.dir, rec, engine);
    } catch (err) {
      throw new ConsoleError('BACKUP_REQUIRED', `the backup file changed or is missing: ${(err as Error).message}`);
    }
    return rec;
  }

  /** Insert a new record with a fresh id. */
  private async save(r: Omit<BackupRecord, 'backupId'>): Promise<BackupRecord> {
    const rec: BackupRecord = { backupId: randomUUID(), ...r };
    await this.deps.repo.insert(rec);
    return rec;
  }
}
