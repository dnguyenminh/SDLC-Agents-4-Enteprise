/**
 * SA4E-481: Shared DTOs, error codes, and scope helpers for branch/worktree ref isolation.
 */
import type { KBScope } from '../models.js';
import { isDefaultBranch, isSentinelRef } from '../../../shared/git-ref-normalizer.js';

/** Structured error codes matching TDD §7. */
export const REF_ERROR_CODES = {
  DIRECT_SHARED_FORBIDDEN: 'KB_DIRECT_SHARED_INGEST_FORBIDDEN',
  INVALID_REF_NAME: 'KB_INVALID_REF_NAME',
  INVALID_PAYLOAD: 'KB_INVALID_PAYLOAD',
  UNAUTHORIZED: 'KB_FINALIZE_UNAUTHORIZED',
  FORBIDDEN: 'KB_FINALIZE_FORBIDDEN',
  PROJECT_NOT_FOUND: 'KB_PROJECT_NOT_FOUND',
  MERGE_NOT_VERIFIED: 'KB_MERGE_NOT_VERIFIED',
  IDEMPOTENCY_CONFLICT: 'KB_IDEMPOTENCY_KEY_CONFLICT',
  INVALID_FINALIZE_TARGET: 'KB_INVALID_FINALIZE_TARGET',
  RECONCILE_EMPTY_REFS: 'KB_RECONCILE_EMPTY_REFS',
  INTERNAL_ERROR: 'KB_FINALIZE_INTERNAL_ERROR',
} as const;

export type RefErrorCode = (typeof REF_ERROR_CODES)[keyof typeof REF_ERROR_CODES];

/** Typed error carrying an HTTP status and canonical error code. */
export class RefOperationError extends Error {
  constructor(
    public readonly code: RefErrorCode,
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'RefOperationError';
  }
}

export type TriggerSource = 'ci' | 'extension' | 'reconcile' | 'admin-ui';
export type VerificationSource = 'git-remote' | 'client-git' | 'manual-override';
export type MergeStatus = 'merged' | 'unverified';

export interface MergeEvidenceInput {
  mergeCheck?: 'ancestor';
  mergeCommitSha?: string | null;
  checkedAt?: string | null;
  prUrl?: string | null;
}

export interface MergeVerificationResult {
  mergeStatus: MergeStatus;
  verificationSource: VerificationSource;
  mergeCommitSha: string | null;
  mergedAt: string | null;
  prUrl: string | null;
  checkedBy: string | null;
}

export interface FinalizeRequest {
  projectId: string;
  refName: string;
  mergedInto: string;
  commitSha?: string | null;
  dryRun?: boolean;
  override?: boolean;
  triggerSource?: TriggerSource;
  idempotencyKey?: string | null;
  evidence?: MergeEvidenceInput;
}

export interface FinalizeResult {
  dryRun: boolean;
  idempotentReplay: boolean;
  projectId: string;
  refName: string;
  mergedInto: string;
  mergeStatus: MergeStatus;
  verificationSource: VerificationSource;
  override: boolean;
  promoteCount: number;
  supersedeCount: number;
  archiveCount: number;
  maskedOnPromoteCount?: number;
  obsoleteSnapshotCount?: number;
  evidence: {
    mergeCommitSha: string | null;
    mergedAt: string | null;
    prUrl: string | null;
    checkedBy: string | null;
  };
  auditId: number | null;
  snapshotRetention: { status: 'ok' | 'warning' | 'skipped'; deletedSnapshots: number };
}

export interface ActiveRefItem {
  refName: string;
  workspaceEntryCount: number;
  archivedCount: number;
  owner: string | null;
  lastUpdatedAt: string | null;
  activeSnapshotId: string | null;
  projectEntryCount?: number;
  mergeVerificationStatus?: 'merged' | 'unverified' | 'unknown';
}

export interface ActiveRefsResponse {
  projectId: string;
  refs: ActiveRefItem[];
  total: number;
}

export interface ReconcileRequest {
  projectId: string;
  activeRefs: string[];
  mergedInto?: string;
  dryRun?: boolean;
  allowEmptyActiveRefs?: boolean;
}

export interface ReconcileResult {
  projectId: string;
  dryRun: boolean;
  evaluatedRefs: number;
  truncated: boolean;
  remainingCount: number;
  results: FinalizeResult[];
  skipped: Array<{ refName: string; reason: string }>;
}

/** Case-insensitive check for forbidden direct `SHARED` ingest (SEC-11). */
export function isDirectSharedScope(scope: unknown): boolean {
  return String(scope ?? '').trim().toUpperCase() === 'SHARED';
}

/** Resolve default ingest scope: `WORKSPACE` on feature branches, `PROJECT` otherwise. */
export function resolveIngestScope(explicitScope: unknown, refName: string | null): KBScope {
  if (typeof explicitScope === 'string' && explicitScope.trim().length > 0) {
    return explicitScope.trim().toUpperCase() as KBScope;
  }
  if (refName && !isSentinelRef(refName) && !isDefaultBranch(refName)) {
    return 'WORKSPACE';
  }
  return 'PROJECT';
}
