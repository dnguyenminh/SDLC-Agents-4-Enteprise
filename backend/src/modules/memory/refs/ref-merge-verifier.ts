/**
 * SA4E-481: 3-tier MergeVerificationService.
 * Tier 1: Git Remote API (5s timeout, 30s TTL cache per SEC-09).
 * Tier 2: client-git ancestor evidence (freshness check + KB_ALLOW_CLIENT_GIT_PROMOTION policy per SEC-01).
 * Tier 3: manual-override confirmation gate.
 */
import type { MergeEvidenceInput, MergeVerificationResult } from './ref-models.js';
import { REF_ERROR_CODES, RefOperationError } from './ref-models.js';

export interface GitRemoteVerifier {
  verifyMerged(opts: {
    projectId: string; refName: string; mergedInto: string; timeoutMs: number;
  }): Promise<{ merged: boolean; mergeCommitSha?: string | null; mergedAt?: string | null; prUrl?: string | null } | null>;
}

interface CacheEntry {
  expiresAt: number;
  result: { merged: boolean; mergeCommitSha: string | null; mergedAt: string | null; prUrl: string | null } | null;
}

const DEFAULT_TIMEOUT_MS = 5000;
const CACHE_TTL_MS = 30_000;
const MAX_EVIDENCE_AGE_MS = 10 * 60_000;
const MAX_EVIDENCE_FUTURE_MS = 60_000;

/** Read configured Tier-1 timeout from env (`KB_GIT_REMOTE_TIMEOUT_MS`). */
function getRemoteTimeoutMs(): number {
  const parsed = Number(process.env.KB_GIT_REMOTE_TIMEOUT_MS ?? DEFAULT_TIMEOUT_MS);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_TIMEOUT_MS;
}

/** Policy gate for trusting client-asserted Tier-2 evidence (SEC-01). */
function isClientGitPromotionAllowed(): boolean {
  const raw = (process.env.KB_ALLOW_CLIENT_GIT_PROMOTION ?? 'false').trim().toLowerCase();
  return raw === 'true' || raw === '1';
}

/** Validate `evidence.checkedAt` freshness (reject >10 min old or >1 min in future). */
function isFreshEvidenceTimestamp(checkedAt: string | null | undefined, nowMs: number): boolean {
  if (!checkedAt) return false;
  const parsed = Date.parse(checkedAt);
  if (!Number.isFinite(parsed)) return false;
  if (nowMs - parsed > MAX_EVIDENCE_AGE_MS) return false;
  if (parsed - nowMs > MAX_EVIDENCE_FUTURE_MS) return false;
  return true;
}

/** Validate commit SHA syntax if provided. */
export function isValidCommitSha(sha: string | null | undefined): boolean {
  if (!sha) return true;
  return /^[0-9a-f]{7,40}$/i.test(sha);
}

export class MergeVerificationService {
  private readonly cache = new Map<string, CacheEntry>();

  constructor(private readonly remoteVerifier?: GitRemoteVerifier) {}

  /** Run Tier 1 -> Tier 2 -> Tier 3 merge verification chain. */
  async verify(opts: {
    projectId: string;
    refName: string;
    mergedInto: string;
    actorId: string;
    evidence?: MergeEvidenceInput;
    commitSha?: string | null;
    isAdmin?: boolean;
    isCi?: boolean;
    nowMs?: number;
  }): Promise<MergeVerificationResult> {
    const nowMs = opts.nowMs ?? Date.now();
    const tier1 = await this.tryTier1Remote(opts.projectId, opts.refName, opts.mergedInto, nowMs);
    if (tier1?.merged) {
      return {
        mergeStatus: 'merged', verificationSource: 'git-remote',
        mergeCommitSha: tier1.mergeCommitSha ?? opts.commitSha ?? null,
        mergedAt: tier1.mergedAt, prUrl: tier1.prUrl, checkedBy: 'git-remote',
      };
    }
    const tier2 = this.tryTier2ClientGit(opts, nowMs);
    if (tier2) return tier2;
    return {
      mergeStatus: 'unverified', verificationSource: 'manual-override',
      mergeCommitSha: opts.evidence?.mergeCommitSha ?? opts.commitSha ?? null,
      mergedAt: null, prUrl: opts.evidence?.prUrl ?? null, checkedBy: opts.actorId,
    };
  }

  /** Tier 1: Git Remote API with timeout and 30s TTL cache. */
  private async tryTier1Remote(
    projectId: string, refName: string, mergedInto: string, nowMs: number,
  ): Promise<CacheEntry['result']> {
    if (!this.remoteVerifier) return null;
    const key = `${projectId}:${refName}:${mergedInto}`;
    const hit = this.cache.get(key);
    if (hit && hit.expiresAt > nowMs) return hit.result;
    try {
      const res = await this.remoteVerifier.verifyMerged({
        projectId, refName, mergedInto, timeoutMs: getRemoteTimeoutMs(),
      });
      const normalized = res ? {
        merged: res.merged, mergeCommitSha: res.mergeCommitSha ?? null,
        mergedAt: res.mergedAt ?? null, prUrl: res.prUrl ?? null,
      } : null;
      this.cache.set(key, { expiresAt: nowMs + CACHE_TTL_MS, result: normalized });
      return normalized;
    } catch {
      return null;
    }
  }

  /** Tier 2: accept client-git ancestor evidence only if fresh, non-CI, and policy-permitted (SEC-01). */
  private tryTier2ClientGit(
    opts: { actorId: string; evidence?: MergeEvidenceInput; commitSha?: string | null; isAdmin?: boolean; isCi?: boolean },
    nowMs: number,
  ): MergeVerificationResult | null {
    if (opts.isCi) return null;
    const ev = opts.evidence;
    if (!ev || ev.mergeCheck !== 'ancestor') return null;
    if (ev.mergeCommitSha && !isValidCommitSha(ev.mergeCommitSha)) {
      throw new RefOperationError(REF_ERROR_CODES.INVALID_PAYLOAD, 400, 'Invalid mergeCommitSha format');
    }
    if (!isFreshEvidenceTimestamp(ev.checkedAt, nowMs)) return null;
    if (!opts.isAdmin && !isClientGitPromotionAllowed()) return null;
    return {
      mergeStatus: 'merged', verificationSource: 'client-git',
      mergeCommitSha: ev.mergeCommitSha ?? opts.commitSha ?? null,
      mergedAt: null, prUrl: ev.prUrl ?? null, checkedBy: opts.actorId,
    };
  }
}
