/**
 * SA4E-479 — MigrationAudit: audit-first wrapper over `recordAudit` with a hash chain (TDD 11, BR-09).
 * `entryHash = sha256(prevHash + canonicalJson(payload))`; `prevHash` is the previous MIGRATION_* entry.
 * Write failures surface as AUDIT_FAILED so no change happens unaudited.
 */
import { createHash } from 'node:crypto';
import { ConsoleError } from '../models/ConsoleError.js';
import { canonicalJson } from '../util/canonicalJson.js';

/** Audit action names (FSD UC-09). */
export const MIGRATION_ACTIONS = [
  'MIGRATION_PLAN', 'MIGRATION_APPLY_START', 'MIGRATION_APPLY_RESULT', 'MIGRATION_APPLY_REFUSED',
  'MIGRATION_ROLLBACK', 'MIGRATION_VERIFY', 'BACKUP_RECORD', 'BACKUP_TRIGGER', 'BACKUP_DELETE', 'JOB_CANCEL',
] as const;
export type MigrationAction = (typeof MIGRATION_ACTIONS)[number];

/** Whitelisted payload: never carries secrets (BR-10). */
export interface AuditPayload {
  readonly migrationId: string;
  readonly planHash?: string | null;
  readonly jobId?: string | null;
  readonly backupId?: string | null;
  readonly result?: string;
  readonly reason?: string;
  readonly impersonating?: boolean;
}

/** The acting admin. */
export interface AuditActor { readonly userId: string; readonly username: string; readonly ip: string }

/** Storage port (default adapter = `recordAudit` + audit_log read). */
export interface AuditSink {
  write(actor: AuditActor, action: string, resourceId: string, changes: string): Promise<void>;
  lastEntryHash(): Promise<string>;
  listEntries?(): Promise<Array<{ action?: string; changes: string }>>;
}

/** Compute the chain hash of one entry. */
export function entryHash(prevHash: string, payload: AuditPayload): string {
  return createHash('sha256').update(prevHash + canonicalJson(payload)).digest('hex');
}

/** Audit-first recorder. Calls are serialised so the chain stays linear. */
export class MigrationAudit {
  private last: string | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly sink: AuditSink) {}

  /** Record one entry; resolves once it is persisted. @throws ConsoleError AUDIT_FAILED */
  record(actor: AuditActor, action: MigrationAction, payload: AuditPayload): Promise<string> {
    const run = this.queue.then(() => this.append(actor, action, payload));
    this.queue = run.catch(() => undefined); // keep the queue alive; the caller still gets the rejection
    return run;
  }

  /** Append under the queue lock. */
  private async append(actor: AuditActor, action: MigrationAction, payload: AuditPayload): Promise<string> {
    try {
      const prev = this.last ?? await this.sink.lastEntryHash();
      const hash = entryHash(prev, payload);
      const changes = JSON.stringify({ ...payload, prevHash: prev, entryHash: hash });
      await this.sink.write(actor, action, payload.migrationId, changes);
      this.last = hash;
      return hash;
    } catch (err) {
      throw new ConsoleError('AUDIT_FAILED', 'audit write failed; nothing was changed', { cause: (err as Error).message });
    }
  }
}
