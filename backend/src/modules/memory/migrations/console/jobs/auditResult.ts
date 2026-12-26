/**
 * SA4E-479 — adapter: the `JobResultAuditor` port over `MigrationAudit` (MIGRATION_APPLY_RESULT).
 */
import type { AuditActor, MigrationAudit } from '../audit/MigrationAudit.js';
import type { JobResultAuditor } from '../models/JobRunnerTypes.js';

/** Wrap a MigrationAudit as the runner's end-of-job auditor. */
export function auditResultWith(audit: MigrationAudit): JobResultAuditor {
  return {
    recordResult: (actor: AuditActor, p) => audit.record(actor, 'MIGRATION_APPLY_RESULT', {
      migrationId: p.migrationId, planHash: p.planHash, jobId: p.jobId, backupId: p.backupId, result: p.result,
    }),
  };
}
