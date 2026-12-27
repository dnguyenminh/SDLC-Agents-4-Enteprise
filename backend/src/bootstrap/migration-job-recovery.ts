/**
 * SA4E-479 — startup hook: recover migration jobs orphaned by a dead process (TDD 5).
 * Runs right after the admin DB init (which created `migration_jobs`). A failure is logged as an
 * error and does not stop the server: the console then still refuses work through its own guards.
 */
import type pino from 'pino';
import { getDbAdapter } from '../admin/db/core.js';
import { adminAuditSink } from '../modules/memory/migrations/console/audit/adminAuditSink.js';
import { MigrationAudit } from '../modules/memory/migrations/console/audit/MigrationAudit.js';
import { auditResultWith } from '../modules/memory/migrations/console/jobs/auditResult.js';
import { recoverInterruptedJobs } from '../modules/memory/migrations/console/jobs/JobRecovery.js';

/** Mark orphaned jobs `interrupted` and audit them; logs the outcome. */
export async function recoverMigrationJobs(logger: pino.Logger): Promise<void> {
  try {
    const recovered = await recoverInterruptedJobs(getDbAdapter(), auditResultWith(new MigrationAudit(adminAuditSink)));
    if (recovered.length > 0) logger.warn({ recovered }, 'SA4E-479: migration jobs marked interrupted at startup');
  } catch (err) {
    logger.error({ err }, 'SA4E-479: migration job recovery failed; orphaned jobs keep their state until the next start');
  }
}
