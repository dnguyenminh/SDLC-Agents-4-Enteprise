/**
 * SA4E-481: RefFinalizeService — single idempotent finalize orchestrator for all 4 triggers.
 * Enforces SEC-01 (authz + Tier-2 freshness), SEC-04 (explicit scope/ref_name guards),
 * SEC-06 (actor/project/key-bound idempotency), SEC-11 (secret/PII scan+mask before promote),
 * and ADR-04 (detach pointer then best-effort `runSnapshotRetention(db)`).
 */
import pino from 'pino';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { runSnapshotRetention } from '../../../engine/db/snapshot-retention.js';
import { getGovernedMasker } from '../security/GovernedMasker.js';
import { assertCanFinalize, assertProjectAccess, isAdminActor, isCiFinalizeActor, logRefSecurityDenied, type RefActor } from './ref-authz-guard.js';
import { RefFinalizeRepository, type AuditRow, type CandidateWorkspaceRow } from './ref-finalize-repo.js';
import { computePayloadHash, countObsoleteSnapshots, normalizeAndValidateTarget } from './ref-finalize-helpers.js';
import { MergeVerificationService } from './ref-merge-verifier.js';
import {
  REF_ERROR_CODES, RefOperationError,
  type ActiveRefsResponse, type FinalizeRequest, type FinalizeResult,
} from './ref-models.js';

const logger = pino({ name: 'ref-finalize-service' });

export class RefFinalizeService {
  private readonly repo: RefFinalizeRepository;
  private readonly verifier: MergeVerificationService;

  constructor(private readonly db: DatabaseAdapter, verifier?: MergeVerificationService) {
    this.repo = new RefFinalizeRepository(db);
    this.verifier = verifier ?? new MergeVerificationService();
  }

  /** List active branch refs for `GET /api/kb/refs/active` (SEC-02 enforced). */
  async listActive(actor: RefActor, projectId: string, includeArchived = false, limit = 100): Promise<ActiveRefsResponse> {
    assertProjectAccess(actor, projectId);
    const bounded = Math.max(1, Math.min(limit, 500));
    const refs = await this.repo.listActiveRefs(projectId, includeArchived, bounded);
    return { projectId, refs, total: refs.length };
  }

  /** Execute or preview (`dryRun: true`) branch finalization. */
  async finalize(actor: RefActor, req: FinalizeRequest, requestId?: string): Promise<FinalizeResult> {
    const { refName, mergedInto } = normalizeAndValidateTarget(req);
    const dryRun = Boolean(req.dryRun);
    const payloadHash = computePayloadHash(req, refName, mergedInto);
    const idempotencyKey = !dryRun && req.idempotencyKey?.trim() ? req.idempotencyKey.trim().slice(0, 128) : null;
    if (idempotencyKey) {
      assertProjectAccess(actor, req.projectId, requestId);
      const replay = await this.checkIdempotencyReplay(actor, req.projectId, idempotencyKey, payloadHash, requestId);
      if (replay) return replay;
    }
    await assertCanFinalize(this.db, { actor, projectId: req.projectId, refName, triggerSource: req.triggerSource, override: req.override, requestId });
    const verification = await this.verifier.verify({
      projectId: req.projectId, refName, mergedInto, actorId: actor.id,
      evidence: req.evidence, commitSha: req.commitSha, isAdmin: isAdminActor(actor),
      isCi: isCiFinalizeActor(actor) || Boolean(actor.isCiToken),
    });
    if (!dryRun && verification.mergeStatus === 'unverified' && !req.override) {
      logRefSecurityDenied('kb.ref.finalize.denied', { actor: actor.id, projectId: req.projectId, refName, reason: 'merge-not-verified', requestId });
      throw new RefOperationError(REF_ERROR_CODES.MERGE_NOT_VERIFIED, 409, 'Branch merge is not verified; explicit override required');
    }
    return this.executePlan(actor, req, refName, mergedInto, dryRun, verification, idempotencyKey, payloadHash);
  }

  /** Validate `Idempotency-Key` bound to `(actor.id, projectId, key)` + `payloadHash` (SEC-06). */
  private async checkIdempotencyReplay(
    actor: RefActor, projectId: string, key: string, payloadHash: string, requestId?: string,
  ): Promise<FinalizeResult | null> {
    const existing = await this.repo.findByIdempotencyKey(key);
    if (!existing) return null;
    if (existing.actor !== actor.id || existing.project_id !== projectId || existing.payload_hash !== payloadHash) {
      logRefSecurityDenied('kb.ref.finalize.denied', { actor: actor.id, projectId, refName: existing.ref_name, reason: 'idempotency-key-conflict', requestId });
      throw new RefOperationError(REF_ERROR_CODES.IDEMPOTENCY_CONFLICT, 409, 'Idempotency-Key reused with different actor, project, or payload');
    }
    return this.auditRowToResult(existing);
  }

  /** Map a stored audit row to an idempotent replay response. */
  private auditRowToResult(row: AuditRow): FinalizeResult {
    return {
      dryRun: false, idempotentReplay: true, projectId: row.project_id, refName: row.ref_name, mergedInto: row.merged_into,
      mergeStatus: row.merge_status, verificationSource: row.verification_source, override: Boolean(row.override),
      promoteCount: Number(row.promote_count), supersedeCount: Number(row.supersede_count), archiveCount: Number(row.archive_count),
      evidence: { mergeCommitSha: row.merge_commit_sha, mergedAt: row.merged_at, prUrl: row.pr_url, checkedBy: row.checked_by },
      auditId: Number(row.id), snapshotRetention: { status: 'skipped', deletedSnapshots: 0 },
    };
  }

  /** Scan & mask secrets/PII on promotion candidates before `WORKSPACE -> PROJECT` (SEC-11). */
  private async scanAndMaskCandidates(
    rows: CandidateWorkspaceRow[], dryRun: boolean,
  ): Promise<{ maskedCount: number }> {
    const masker = getGovernedMasker();
    let maskedCount = 0;
    for (const row of rows) {
      const contentRes = await masker.maskForStorage(row.content);
      const summaryRes = await masker.maskForStorage(row.summary);
      if (contentRes.findingCount > 0 || summaryRes.findingCount > 0) {
        maskedCount += 1;
        if (!dryRun) await this.repo.applyMaskToEntry(row.id, contentRes.maskedText, summaryRes.maskedText);
      }
    }
    return { maskedCount };
  }

  /** Execute dry-run preview OR atomic commit + pointer detach + best-effort retention. */
  private async executePlan(
    actor: RefActor, req: FinalizeRequest, refName: string, mergedInto: string, dryRun: boolean,
    verification: Awaited<ReturnType<MergeVerificationService['verify']>>,
    idempotencyKey: string | null, payloadHash: string,
  ): Promise<FinalizeResult> {
    const plan = await this.repo.computePlan(req.projectId, refName);
    if (dryRun) {
      const { maskedCount } = await this.scanAndMaskCandidates(plan.promoteRows, true);
      const obsoleteSnapshotCount = await countObsoleteSnapshots(this.db, req.projectId, refName);
      return {
        dryRun: true, idempotentReplay: false, projectId: req.projectId, refName, mergedInto,
        mergeStatus: verification.mergeStatus, verificationSource: verification.verificationSource, override: Boolean(req.override),
        promoteCount: plan.promoteRows.length, supersedeCount: plan.supersedeCount, archiveCount: plan.archiveRows.length,
        maskedOnPromoteCount: maskedCount, obsoleteSnapshotCount,
        evidence: { mergeCommitSha: verification.mergeCommitSha, mergedAt: verification.mergedAt, prUrl: verification.prUrl, checkedBy: verification.checkedBy },
        auditId: null, snapshotRetention: { status: 'skipped', deletedSnapshots: 0 },
      };
    }
    const nowIso = new Date().toISOString();
    let maskedCount = 0, supersedeCount = 0, promoteCount = 0, archiveCount = 0, auditId = 0;
    await this.db.transactionAsync(async () => {
      maskedCount = (await this.scanAndMaskCandidates(plan.promoteRows, false)).maskedCount;
      supersedeCount = await this.repo.supersedeProjectRows(req.projectId, plan.promoteSources, nowIso);
      promoteCount = await this.repo.promoteWorkspaceRows(req.projectId, refName, plan.promoteRows.map((r) => r.id), nowIso);
      archiveCount = await this.repo.archiveRemaining(req.projectId, refName, nowIso);
      auditId = await this.repo.insertAudit({
        projectId: req.projectId, refName, mergedInto, actor: actor.id,
        triggerSource: req.triggerSource ?? 'extension', verificationSource: verification.verificationSource,
        mergeStatus: verification.mergeStatus, mergeCommitSha: verification.mergeCommitSha,
        mergedAt: verification.mergedAt, prUrl: verification.prUrl, checkedBy: verification.checkedBy,
        override: Boolean(req.override), promoteCount, supersedeCount, archiveCount, idempotencyKey, payloadHash,
      });
    });
    const snapshotRetention = await this.runPostCommitRetention(req.projectId, refName);
    return {
      dryRun: false, idempotentReplay: false, projectId: req.projectId, refName, mergedInto,
      mergeStatus: verification.mergeStatus, verificationSource: verification.verificationSource, override: Boolean(req.override),
      promoteCount, supersedeCount, archiveCount, maskedOnPromoteCount: maskedCount,
      evidence: { mergeCommitSha: verification.mergeCommitSha, mergedAt: verification.mergedAt, prUrl: verification.prUrl, checkedBy: verification.checkedBy },
      auditId, snapshotRetention,
    };
  }

  /** ADR-04: Detach pointer AFTER commit, then invoke best-effort `runSnapshotRetention(db)`. */
  private async runPostCommitRetention(projectId: string, refName: string): Promise<FinalizeResult['snapshotRetention']> {
    await this.repo.detachRefIndexPointer(projectId, refName);
    try {
      const res = await runSnapshotRetention(this.db, { keepReady: 2, staleBuildingHours: 24 });
      return { status: 'ok', deletedSnapshots: res.deletedSnapshots };
    } catch (err) {
      logger.warn({ err, projectId, refName }, '[ref-finalize] Best-effort snapshot retention failed');
      return { status: 'warning', deletedSnapshots: 0 };
    }
  }
}
