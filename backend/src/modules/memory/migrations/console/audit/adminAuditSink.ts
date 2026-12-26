/** SA4E-479 — default AuditSink: `recordAudit` for writes, `audit_log` for the chain head. */
import { recordAudit } from '../../../../../admin/db/audit.js';
import { getDbAdapter } from '../../../../../admin/db/core.js';
import type { AuditActor, AuditSink } from './MigrationAudit.js';

const GENESIS = '0'.repeat(64);

/** Sink over the admin audit table. */
export const adminAuditSink: AuditSink = {
  async write(actor: AuditActor, action: string, resourceId: string, changes: string): Promise<void> {
    await recordAudit(actor.userId, actor.username, action, 'migration', resourceId, changes, actor.ip);
  },
  async lastEntryHash(): Promise<string> {
    const row = await getDbAdapter().getAsync<{ changes: string }>(
      `SELECT changes FROM audit_log WHERE resource = 'migration' AND changes <> ''
       ORDER BY timestamp DESC LIMIT 1`);
    if (!row) return GENESIS;
    const parsed = JSON.parse(row.changes) as { entryHash?: string };
    return parsed.entryHash ?? GENESIS;
  },
  async listEntries(): Promise<Array<{ action?: string; changes: string }>> {
    return getDbAdapter().allAsync<{ action: string; changes: string }>(
      `SELECT action, changes FROM audit_log WHERE resource = 'migration' AND changes <> ''
       ORDER BY timestamp ASC`);
  },
};
