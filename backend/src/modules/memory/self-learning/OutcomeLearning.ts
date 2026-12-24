/**
 * SA4E-474 (AC-H.5) — mem_outcome → score recompute. Called after an outcome row is recorded:
 * the entry's quality_scores row changes with the new outcome factor. A failure is logged and
 * reported to the caller (never swallowed), but it does not undo the recorded outcome.
 */
import type { Logger } from 'pino';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { SelfLearningService } from './SelfLearningService.js';
import type { SelfLearningPass } from './models/SelfLearning.js';

/** Pass result, or the error text when the pass failed. */
export type OutcomeLearning = SelfLearningPass | { enabled: true; error: string };

/** Re-score the entry (flag-guarded) after `mem_outcome`. */
export async function learnFromOutcome(
  db: DatabaseAdapter, entryId: number, logger: Logger,
): Promise<OutcomeLearning> {
  try {
    return await new SelfLearningService(db, logger).run([entryId]);
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    logger.error({ entryId, err: error }, 'self-learning rescore after outcome failed');
    return { enabled: true, error: error.slice(0, 120) };
  }
}
