/**
 * QuarantineService — the B-19 hold / review side table (TDD §7.5).
 *
 * An entry held BEFORE chunking has a quarantine row and no published chunk;
 * a chunk-level hold may have a masked chunk with `quarantine_state != 'none'`
 * and NO vector. An open hold is never searchable. `reason_detail` is masked
 * before it is stored, and every transition carries the reviewer actor.
 */
import pino from 'pino';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import type { Actor } from './ActorResolver.js';
import type { TrustTier } from './TrustTierClassifier.js';
import { getGovernedMasker } from './GovernedMasker.js';
import { GovernedAuditWriter } from './GovernedAuditWriter.js';

const logger = pino({ name: 'quarantine-service' });
export type QuarantineState = 'quarantined' | 'blocked';

export type QuarantineResolution = 'promoted' | 'dismissed';

export interface QuarantineHoldInput {
  entryId: number;
  chunkId?: number | null;
  projectId: string;
  scope?: string;
  state: QuarantineState;
  reasonCode: string;
  reasonDetail: string;
  trustTier: TrustTier;
  actor: Actor;
}

export interface QuarantineHoldResult {
  quarantineId: number;
  state: QuarantineState;
  searchable: boolean;
}

export interface QuarantineReviewResult {
  quarantineId: number;
  resolution: QuarantineResolution;
  reviewedBy: string;
}

/** A quarantine row as the review needs it (the attribution of the audit row). */
export interface QuarantineTarget {
  id: number;
  entry_id: number;
  chunk_id: number | null;
  project_id: string;
  state: QuarantineState;
  reason_code: string;
  trust_tier: string;
  actor: string;
  actor_source: string;
  created_at: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  resolution: string | null;
}

const HOLD_INSERT = `INSERT INTO knowledge_quarantine
  (entry_id, chunk_id, project_id, state, reason_code, reason_detail, trust_tier, actor, actor_source)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`;

export class QuarantineService {
  constructor(
    private readonly db: DatabaseAdapter,
    private readonly masker = getGovernedMasker(),
    private readonly audit = new GovernedAuditWriter(db),
  ) {}

  /**
   * Hold a target — the row is written, the target stays unsearchable.
   *
   * The hold + its QUARANTINE audit row are ONE transaction (B-22): a failing
   * audit rolls the hold back.
   */
  async hold(input: QuarantineHoldInput): Promise<QuarantineHoldResult> {
    const reasonDetail = await this.maskDetail(input.reasonDetail);
    const quarantineId = await this.audit.writeInTransaction({
      operation: 'QUARANTINE',
      projectId: input.projectId,
      scope: input.scope ?? 'PROJECT',
      entryId: input.entryId,
      chunkId: input.chunkId ?? null,
      actor: input.actor,
      details: { reason_code: input.reasonCode, trust_tier: input.trustTier, state: input.state },
    }, async () => insertHoldRow(this.db, { ...input, reasonDetail }));
    return { quarantineId, state: input.state, searchable: false };
  }

  /**
   * Review a hold.
   *
   * A promotion re-runs masking / trust / chunking / embedding (the caller);
   * a dismissal closes the hold and leaves the target unindexed.
   *
   * The transition + its PROMOTE / DISMISS audit row are ONE transaction
   * (TDD §7.3): a failing audit rolls the transition back.
   */
  async review(
    quarantineId: number, resolution: QuarantineResolution, actor: Actor,
  ): Promise<QuarantineReviewResult> {
    const target = await this.findById(quarantineId);
    await this.audit.writeInTransaction({
      operation: resolution === 'promoted' ? 'PROMOTE' : 'DISMISS',
      projectId: target?.project_id ?? 'legacy',
      scope: 'PROJECT',
      entryId: target?.entry_id ?? null,
      chunkId: target?.chunk_id ?? null,
      actor,
      details: { resolution, state: target?.state ?? 'quarantined' },
    }, async () => {
      await this.db.runAsync(
        `UPDATE knowledge_quarantine SET resolution = ?, reviewed_by = ?, reviewed_at = ?
          WHERE id = ? AND resolution IS NULL`,
        [resolution, actor.actor, new Date().toISOString(), quarantineId],
      );
    });
    return { quarantineId, resolution, reviewedBy: actor.actor };
  }

  /** One quarantine row — `null` when the identity does not exist. */
  async findById(quarantineId: number): Promise<QuarantineTarget | null> {
    const row = await this.db.getAsync<QuarantineTarget>(
      `SELECT id, entry_id, chunk_id, project_id, state, reason_code, trust_tier,
              actor, actor_source, created_at, reviewed_by, reviewed_at, resolution
         FROM knowledge_quarantine WHERE id = ?`,
      [quarantineId],
    );
    if (!row) return null;
    return {
      id: Number(row.id), entry_id: Number(row.entry_id),
      chunk_id: row.chunk_id === null || row.chunk_id === undefined ? null : Number(row.chunk_id),
      project_id: String(row.project_id), state: row.state,
      reason_code: String(row.reason_code ?? ''), trust_tier: String(row.trust_tier ?? ''),
      actor: String(row.actor ?? ''), actor_source: String(row.actor_source ?? ''),
      created_at: String(row.created_at ?? ''),
      reviewed_by: row.reviewed_by ?? null, reviewed_at: row.reviewed_at ?? null,
      resolution: row.resolution ?? null,
    };
  }

  /** The open holds of a project — an open hold is absent from every search path. */
  async listOpen(projectId: string, limit = 50, state?: QuarantineState): Promise<unknown[]> {
    if (state) {
      return this.db.allAsync(
        `SELECT * FROM knowledge_quarantine WHERE project_id = ? AND resolution IS NULL AND state = ?
          ORDER BY id DESC LIMIT ?`,
        [projectId, state, limit],
      );
    }
    return this.db.allAsync(
      `SELECT * FROM knowledge_quarantine WHERE project_id = ? AND resolution IS NULL
        ORDER BY id DESC LIMIT ?`,
      [projectId, limit],
    );
  }

  /** The reason detail is MASKED before it is stored (fail closed). */
  private async maskDetail(detail: string): Promise<string> {
    try {
      const result = await this.masker.maskForStorage(detail);
      return result.maskedText;
    } catch (err) {
      // Fail closed: the detail is replaced, never stored raw — and the failure is logged (no detail text).
      logger.warn({ err: err instanceof Error ? err.message : String(err) }, 'quarantine reason detail masking failed — stored as [REDACTED]');
      return '[REDACTED]';
    }
  }
}

/** Insert the hold row — the statement is chosen by the engine (no try-fallback in a transaction). */
export async function insertHoldRow(
  db: DatabaseAdapter, input: QuarantineHoldInput,
): Promise<number> {
  const params = [
    input.entryId, input.chunkId ?? null, input.projectId, input.state,
    input.reasonCode, input.reasonDetail, input.trustTier,
    input.actor.actor, input.actor.actorSource,
  ];
  if (db.getEngine() === 'postgresql') {
    const row = await db.getAsync<{ id: number }>(`${HOLD_INSERT} RETURNING id`, params);
    return Number(row?.id ?? 0);
  }
  const result = await db.runAsync(HOLD_INSERT, params);
  return Number(result.lastInsertRowid ?? 0);
}