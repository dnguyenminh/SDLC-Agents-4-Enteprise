/**
 * SA4E-474 — models of the self-learning loop: the raw signals read from the DB, the scored
 * dimensions written to `quality_scores.dimensions`, and the four admin counters (AC-H.6).
 * Dimensions are numbers only, so no PII/secret can reach the column (AC-H.7 by construction).
 */
import { z } from 'zod';

/** Raw per-entry signals the quality score is computed from. */
export interface QualitySignals {
  citations: number;
  distinctCitedBy: number;
  successes: number;
  /** All recorded outcomes (success + partial + fail). */
  outcomes: number;
  accessCount: number;
  ageDays: number;
  contentChars: number;
}

/** Score of each dimension, each in [0, 100]. */
export const QualityDimensionsSchema = z.object({
  citation: z.number().min(0).max(100),
  outcome: z.number().min(0).max(100),
  usage: z.number().min(0).max(100),
  recency: z.number().min(0).max(100),
  substance: z.number().min(0).max(100),
}).strict();
export type QualityDimensions = z.infer<typeof QualityDimensionsSchema>;

/** Result of scoring one entry. */
export interface QualityResult {
  entryId: number;
  totalScore: number;
  dimensions: QualityDimensions;
}

/** The four self-learning counters of AC-H.6. */
export interface SelfLearningStats {
  citationsRecorded: number;
  entriesScored: number;
  promotionCandidates: number;
  promotionsApproved: number;
  promotionsRejected: number;
  /** approved / (approved + rejected); null while nothing has been reviewed. */
  promoteRate: number | null;
}

/** Outcome of one self-learning pass after an answer or an outcome. */
export interface SelfLearningPass {
  enabled: boolean;
  scored: number;
  queued: number;
}
