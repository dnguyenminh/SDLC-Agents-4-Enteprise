/** SA4E-479 — input and output of the guard chain (TDD section 4). */
import type { MigrationDescriptor } from './MigrationDescriptor.js';
import type { PlanKind, PlanRecord } from './PlanRecord.js';
import type { TargetInfo } from './MigrationStatus.js';

/** The authenticated actor (checks 1 to 4 ran at the route layer). */
export interface GuardUser {
  readonly userId: string;
  readonly username: string;
  readonly ip: string;
  /** True when the request carried an admin impersonation header (refused for apply). */
  readonly impersonating: boolean;
}

/** The validated apply body (zod ran at the route layer). */
export interface GuardRequest {
  readonly planId: string;
  readonly planHash: string;
  readonly confirmDatabase?: string;
  readonly backupId?: string;
}

/** Everything the chain needs for one apply or rollback attempt. */
export interface GuardContext {
  readonly descriptor: MigrationDescriptor;
  readonly kind: PlanKind;
  readonly target: TargetInfo;
  readonly user: GuardUser;
  readonly request: GuardRequest;
  /** Id the job will get; goes into the audit entry. */
  readonly jobId: string;
  /** Recomputes the live state fingerprint of the migration (check 9). */
  readonly liveFingerprint: () => Promise<string>;
}

/** What a passing chain returns: the synthetic env for the executor (TDD D2). */
export interface GuardPass {
  readonly env: Readonly<Record<string, string>>;
  readonly plan: PlanRecord;
}
