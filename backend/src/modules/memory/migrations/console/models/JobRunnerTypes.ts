/**
 * SA4E-479 — the ports and inputs of the JobRunner (TDD 5). The route layer (FEAT-003) supplies
 * the context opener (dedicated connection + synthetic env) after the guard chain passed.
 */
import type { AuditActor } from '../audit/MigrationAudit.js';
import type { ExecContext, MigrationExecutor } from './ExecutorContract.js';
import type { JobKind } from './JobRecord.js';
import type { MigrationDescriptor } from './MigrationDescriptor.js';

/** An opened execution context and its cleanup. */
export interface OpenedContext {
  readonly ctx: ExecContext;
  close(): Promise<void>;
}

/** Opens the job's dedicated context for a cancel signal. */
export type ContextOpener = (signal: AbortSignal) => Promise<OpenedContext>;

/** Everything one start needs. */
export interface JobStartRequest {
  readonly jobId: string;
  readonly descriptor: MigrationDescriptor;
  readonly kind: Exclude<JobKind, 'backup'>;
  readonly executor: MigrationExecutor;
  readonly planHash: string | null;
  readonly backupId: string | null;
  readonly actor: AuditActor;
  readonly open: ContextOpener;
}

/** Writes the end-of-job audit entry (MigrationAudit in production). */
export interface JobResultAuditor {
  recordResult(actor: AuditActor, payload: { migrationId: string; planHash: string | null; jobId: string; backupId: string | null; result: string }): Promise<unknown>;
}
