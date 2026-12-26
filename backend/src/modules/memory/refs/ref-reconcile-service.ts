/**
 * SA4E-481: RefReconcileService — bulk reconciliation of stale branch refs.
 * Enforces ADR-07 (`422 KB_RECONCILE_EMPTY_REFS` + batch cap 50), SEC-02 (project access),
 * SEC-03 (Admin-only `allowEmptyActiveRefs`), and SEC-09 (`activeRefs` max 1000, normalize before empty check).
 */
import { getDefaultBranches, validateRefName } from '../../../shared/git-ref-normalizer.js';
import { assertCanReconcileEmpty, assertProjectAccess, type RefActor } from './ref-authz-guard.js';
import type { RefFinalizeService } from './ref-finalize-service.js';
import { REF_ERROR_CODES, RefOperationError, type FinalizeResult, type ReconcileRequest, type ReconcileResult } from './ref-models.js';

const MAX_ACTIVE_REFS_INPUT = 1000;
const DEFAULT_MAX_RECONCILE_BATCH = 50;

/** Read configured batch cap from env (`KB_RECONCILE_MAX_BATCH`). */
function getMaxBatchSize(): number {
  const parsed = Number(process.env.KB_RECONCILE_MAX_BATCH ?? DEFAULT_MAX_RECONCILE_BATCH);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_MAX_RECONCILE_BATCH;
}

/** Normalize, validate, and deduplicate incoming `activeRefs[]` (SEC-09). */
function normalizeActiveRefs(rawRefs: unknown): Set<string> {
  if (!Array.isArray(rawRefs)) {
    throw new RefOperationError(REF_ERROR_CODES.INVALID_PAYLOAD, 400, 'activeRefs must be an array');
  }
  if (rawRefs.length > MAX_ACTIVE_REFS_INPUT) {
    throw new RefOperationError(REF_ERROR_CODES.INVALID_PAYLOAD, 400, `activeRefs exceeds maximum length ${MAX_ACTIVE_REFS_INPUT}`);
  }
  const normalized = new Set<string>();
  for (const item of rawRefs) {
    if (typeof item !== 'string' || !item.trim()) continue;
    const check = validateRefName(item);
    if (check.ok) normalized.add(check.refName);
  }
  return normalized;
}

export class RefReconcileService {
  constructor(private readonly finalizeService: RefFinalizeService) {}

  /** Reconcile stale branch refs absent from `activeRefs`. */
  async reconcile(actor: RefActor, req: ReconcileRequest, requestId?: string): Promise<ReconcileResult> {
    assertProjectAccess(actor, req.projectId, requestId);
    const activeSet = normalizeActiveRefs(req.activeRefs);
    if (activeSet.size === 0 && req.allowEmptyActiveRefs !== true) {
      throw new RefOperationError(
        REF_ERROR_CODES.RECONCILE_EMPTY_REFS, 422,
        'activeRefs is empty; pass allowEmptyActiveRefs: true with Admin permission to proceed',
      );
    }
    if (req.allowEmptyActiveRefs === true) {
      assertCanReconcileEmpty(actor, req.projectId, requestId);
    }
    const mergedInto = req.mergedInto?.trim() || getDefaultBranches()[0] || 'main';
    const dryRun = Boolean(req.dryRun);
    const listing = await this.finalizeService.listActive(actor, req.projectId, false, 500);
    const candidates = listing.refs.map((r) => r.refName).filter((name) => !activeSet.has(name));
    const cap = getMaxBatchSize();
    const batch = candidates.slice(0, cap);
    const remainingCount = Math.max(0, candidates.length - batch.length);
    const results: FinalizeResult[] = [];
    const skipped: Array<{ refName: string; reason: string }> = [];
    for (const refName of batch) {
      try {
        results.push(await this.finalizeService.finalize(actor, {
          projectId: req.projectId, refName, mergedInto, dryRun, triggerSource: 'reconcile',
        }, requestId));
      } catch (err) {
        const msg = err instanceof RefOperationError ? `${err.code}: ${err.message}` : String(err);
        skipped.push({ refName, reason: msg });
      }
    }
    return {
      projectId: req.projectId, dryRun, evaluatedRefs: batch.length,
      truncated: remainingCount > 0, remainingCount, results, skipped,
    };
  }
}
