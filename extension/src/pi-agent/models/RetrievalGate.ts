/**
 * SA4E-472 — models of the Self-RAG retrieval gate: config (mirrors the backend `kbRag.selfRag*`
 * admin settings), the decision, per-segment scores and the decision record that is logged.
 * The record never holds the query text, only its hash (AC-F.6: no sensitive content in logs).
 */
import { z } from 'zod';

/** What the gate decided for one question. */
export type RetrievalDecision = 'RETRIEVE' | 'SKIP_RETRIEVE' | 'RETRIEVE_THEN_RETRY';

/** Why a bounded retry stopped. */
export type RetryStopReason = 'success' | 'max_rounds' | 'budget_exhausted' | 'rewrite_failed' | 'skipped' | 'no_retry';

/** Gate settings. Source of truth is the backend admin config screen (`kbRag` section). */
export interface RetrievalGateConfig {
  enabled: boolean;
  retrieveThreshold: number;
  segmentRelevanceThreshold: number;
  maxRetryRounds: number;
  retryTokenBudget: number;
  graderTimeoutMs: number;
}

/** Defaults equal to the backend defaults (kb-rag-schema.ts) — used until the first sync succeeds. */
export const DEFAULT_RETRIEVAL_GATE_CONFIG: RetrievalGateConfig = {
  enabled: false,
  retrieveThreshold: 0.5,
  segmentRelevanceThreshold: 0.6,
  maxRetryRounds: 2,
  retryTokenBudget: 2000,
  graderTimeoutMs: 2000,
};

/** The `kbRag` slice of GET /api/admin/config the extension reads (zod: protocol payload). */
export const KbRagGateResponseSchema = z.object({
  config: z.object({
    kbRag: z.object({
      selfRagEnabled: z.boolean(),
      selfRagRetrieveThreshold: z.number().min(0).max(1),
      selfRagSegmentThreshold: z.number().min(0).max(1),
      selfRagMaxRetryRounds: z.number().int().min(0).max(5),
      selfRagRetryTokenBudget: z.number().int().min(100),
      selfRagGraderTimeoutMs: z.number().int().min(50),
    }),
  }),
});

/** Relevance of one retrieved segment, in [0, 1]. */
export interface SegmentScore {
  path: string;
  relevanceScore: number;
  included: boolean;
}

/** One logged decision (AC-F.6). */
export interface RetrievalDecisionRecord {
  decision: RetrievalDecision;
  queryHash: string;
  sessionId?: string;
  gateScore: number;
  segmentScores: SegmentScore[];
  retryCount: number;
  stopReason: RetryStopReason;
  failOpen: boolean;
  reason: string;
  timestamp: string;
}
