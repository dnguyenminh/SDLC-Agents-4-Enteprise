/**
 * SA4E-479 — JobRecovery: at server start, jobs left `running` / `queued` by a dead process
 * become `interrupted` and get a MIGRATION_APPLY_RESULT audit entry (TDD 5). Stale advisory
 * locks vanish with their dead sessions; the operator re-plans.
 */
import type { DatabaseAdapter } from '../../../../../database/adapters/DatabaseAdapter.js';
import type { AuditActor } from '../audit/MigrationAudit.js';
import type { JobResultAuditor } from '../models/JobRunnerTypes.js';
import { JobStore } from './JobStore.js';

/** The actor of startup recovery entries. */
export const SYSTEM_ACTOR: AuditActor = { userId: 'system', username: 'system', ip: 'local' };

/**
 * Mark orphaned jobs interrupted and audit each one.
 * @returns the recovered job ids
 * @throws the first store or audit error (the caller logs it at startup)
 */
export async function recoverInterruptedJobs(db: DatabaseAdapter, auditor: JobResultAuditor): Promise<string[]> {
  const store = new JobStore(db);
  const orphans = await store.findByStates(['running', 'queued']);
  for (const job of orphans) {
    await store.update(job.jobId, { state: 'interrupted', endedAt: new Date().toISOString() });
    await auditor.recordResult(SYSTEM_ACTOR, {
      migrationId: job.migrationId, planHash: job.planHash, jobId: job.jobId, backupId: job.backupId, result: 'interrupted',
    });
  }
  return orphans.map((j) => j.jobId);
}
