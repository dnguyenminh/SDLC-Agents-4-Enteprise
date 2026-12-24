/**
 * SA4E-474 — SelfLearningService: the loop that turns answers and outcomes into learning data.
 * After a cited answer / a mem_outcome: score the touched entries (quality_scores), then run one
 * promotion cycle (kb_promotion_queue). Guarded by kbRag.selfLearningEnabled (off = no-op).
 * Failures propagate to the caller, which logs them; they never fail the user-facing answer.
 */
import type { Logger } from 'pino';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { getKbRag } from '../../../config/kb-rag/kb-rag-store.js';
import { ScopePromotionService } from '../promotion/service.js';
import { scoreEntry } from './QualityScoreWriter.js';
import type { SelfLearningPass } from './models/SelfLearning.js';

const MAX_ENTRIES_PER_PASS = 50; // bound the work of one answer (an answer cites few entries)

/** Is the self-learning loop switched on in the admin config screen? */
export function isSelfLearningEnabled(): boolean {
  return getKbRag().selfLearningEnabled;
}

export class SelfLearningService {
  private readonly promotion: ScopePromotionService;

  constructor(private readonly db: DatabaseAdapter, private readonly logger: Logger) {
    this.promotion = new ScopePromotionService(db, logger);
  }

  /** Score the entries and, when any was scored, scan + queue promotion candidates. */
  async run(entryIds: readonly number[]): Promise<SelfLearningPass> {
    if (!isSelfLearningEnabled()) return { enabled: false, scored: 0, queued: 0 };
    const scored = await this.scoreAll([...new Set(entryIds)].slice(0, MAX_ENTRIES_PER_PASS));
    if (scored === 0) return { enabled: true, scored, queued: 0 };
    const queued = await this.promoteCandidates();
    this.logger.info({ scored, queued }, 'self-learning pass complete');
    return { enabled: true, scored, queued };
  }

  private async scoreAll(entryIds: readonly number[]): Promise<number> {
    let scored = 0;
    for (const id of entryIds) {
      if (await scoreEntry(this.db, id)) scored++;
    }
    return scored;
  }

  private async promoteCandidates(): Promise<number> {
    await this.promotion.ensurePromotionQueueTable();
    const candidates = await this.promotion.scanForPromotionCandidates();
    if (candidates.length === 0) return 0;
    const result = await this.promotion.queueCandidates(candidates);
    return result.queued + result.autoApproved;
  }
}
