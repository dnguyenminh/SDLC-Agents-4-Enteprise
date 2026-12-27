/**
 * Promotion review actions (pending list, approve/reject, SHARED promotion, merge promotion).
 * Extracted from promotion/service.ts (BR-18) — no behavior change.
 */

import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { DialectHelper } from '../../../database/dialect/DialectHelper.js';
import type { Logger } from 'pino';
import { getKbRag } from '../../../config/kb-rag/kb-rag-store.js';
import { maskForEmbedding } from '../security/GovernedMasker.js';

export async function listPending(adapter: DatabaseAdapter, limit = 20): Promise<any[]> {
  return adapter.allAsync<any>(`
    SELECT pq.*, ke.summary, ke.type, ke.tier, ke.scope
    FROM kb_promotion_queue pq
    JOIN knowledge_entries ke ON ke.id = pq.entry_id
    WHERE pq.status = 'PENDING'
    ORDER BY pq.score DESC, pq.created_at ASC
    LIMIT ?
  `, [limit]);
}

/** The PENDING queue row of an entry, or undefined. */
async function findPending(adapter: DatabaseAdapter, entryId: number): Promise<any | undefined> {
  return adapter.getAsync<any>(
    'SELECT * FROM kb_promotion_queue WHERE entry_id = ? AND status = ?',
    [entryId, 'PENDING'],
  );
}

/** Approve a pending promotion: status APPROVED and scope USER -> target (AC-H.3). */
export async function approve(
  adapter: DatabaseAdapter, dialect: DialectHelper, logger: Logger,
  entryId: number, reviewerId: string, comment: string,
): Promise<boolean> {
  const promo = await findPending(adapter, entryId);
  if (!promo) return false;
  const safeComment = await maskForEmbedding(comment); // AC-H.7: reviewer text may hold PII
  await adapter.transactionAsync(async () => {
    await adapter.runAsync(`
      UPDATE kb_promotion_queue
      SET status = 'APPROVED', reviewed_by = ?, review_comment = ?, reviewed_at = ${dialect.now()}
      WHERE promotion_id = ?
    `, [reviewerId, safeComment, promo.promotion_id]);
    await adapter.runAsync(
      `UPDATE knowledge_entries SET scope = ?, updated_at = ${dialect.now()} WHERE id = ?`,
      [promo.target_tier, entryId],
    );
  });
  logger.info({ entryId, target: promo.target_tier, reviewer: reviewerId }, 'Promotion approved');
  return true;
}

/**
 * Reject a pending promotion and start the cooldown (AC-H.4): the next scan skips the entry until
 * `cooldown_until`. Days come from kbRag.selfLearningCooldownDays unless the reviewer passes one.
 */
export async function reject(
  adapter: DatabaseAdapter, dialect: DialectHelper, logger: Logger,
  entryId: number, reviewerId: string, comment: string, cooldownDays?: number,
): Promise<boolean> {
  const promo = await findPending(adapter, entryId);
  if (!promo) return false;
  const days = cooldownDays ?? getKbRag().selfLearningCooldownDays;
  const cooldownUntil = new Date(Date.now() + days * 86_400_000).toISOString();
  const safeComment = await maskForEmbedding(comment); // AC-H.7
  await adapter.runAsync(`
    UPDATE kb_promotion_queue
    SET status = 'REJECTED', reviewed_by = ?, review_comment = ?, reviewed_at = ${dialect.now()}, cooldown_until = ?
    WHERE promotion_id = ?
  `, [reviewerId, safeComment, cooldownUntil, promo.promotion_id]);
  logger.info({ entryId, reviewer: reviewerId, cooldownUntil }, 'Promotion rejected (cooldown set)');
  return true;
}
export async function requestSharedPromotion(
  adapter: DatabaseAdapter, logger: Logger, entryId: number, reason: string,
): Promise<boolean> {
  const entry = await adapter.getAsync<any>(
    'SELECT * FROM knowledge_entries WHERE id = ? AND scope = ?',
    [entryId, 'PROJECT'],
  );
  if (!entry) return false;

  const existing = await adapter.getAsync<any>(
    "SELECT 1 FROM kb_promotion_queue WHERE entry_id = ? AND target_tier = 'SHARED' AND status = 'PENDING'",
    [entryId],
  );
  if (existing) return false;

  const promotionId = `promo-shared-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await adapter.runAsync(`
    INSERT INTO kb_promotion_queue (promotion_id, entry_id, source_tier, target_tier, reason, score, status)
    VALUES (?, ?, 'PROJECT', 'SHARED', ?, 0, 'PENDING')
  `, [promotionId, entryId, reason]);

  logger.info({ entryId, reason }, 'SHARED promotion requested');
  return true;
}

export async function promoteOnMerge(
  adapter: DatabaseAdapter, dialect: DialectHelper, logger: Logger, ticketKey: string,
): Promise<{ promoted: number; skipped: number }> {
  const entries = await adapter.allAsync<any>(`
    SELECT id, scope FROM knowledge_entries
    WHERE scope = 'USER'
      AND archived = 0
      AND (
        tags LIKE ? OR source LIKE ? OR summary LIKE ?
      )
  `, [`%${ticketKey}%`, `%${ticketKey}%`, `%${ticketKey}%`]);

  let promoted = 0;
  let skipped = 0;

  await adapter.transactionAsync(async () => {
    for (const entry of entries) {
      if (entry.scope !== 'USER') { skipped++; continue; }
      await adapter.runAsync(
        `UPDATE knowledge_entries SET scope = 'PROJECT', updated_at = ${dialect.now()} WHERE id = ?`,
        [entry.id],
      );
      await adapter.runAsync(
        `INSERT INTO consolidation_log (entry_id, from_tier, to_tier, reason) VALUES (?, 'USER', 'PROJECT', ?)`,
        [entry.id, `Auto-promoted on merge/release: ${ticketKey}`],
      );
      promoted++;
    }
  });

  logger.info({ ticketKey, promoted, skipped, total: entries.length }, 'promoteOnMerge completed');
  return { promoted, skipped };
}
