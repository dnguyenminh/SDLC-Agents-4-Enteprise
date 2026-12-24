/** SA4E-469 — models of the offline rerank evaluation harness. */
import { z } from 'zod';
/** Fixture file: a small seeded corpus + labelled questions. */
export const RerankFixtureSchema = z.object({
  name: z.string(),
  description: z.string(),
  corpus: z.array(z.object({ id: z.number().int().positive(), text: z.string().min(1) })).min(10),
  queries: z.array(z.object({ id: z.string(), text: z.string().min(1), relevant: z.array(z.number().int()).min(1) })).min(30),
});
export type RerankFixture = z.infer<typeof RerankFixtureSchema>;
/** Before/after metric pair. */
export interface MetricPair { readonly before: number; readonly after: number; readonly relativeChange: number }
/** Report written to documents/SA4E-469/evidence/rerank-eval.report.json. */
export interface RerankEvalReport {
  readonly fixture: string;
  readonly queries: number;
  readonly modelId: string;
  readonly ndcg10: MetricPair;
  readonly recall10: MetricPair;
  readonly rerankLatencyMs: { readonly p50: number; readonly p95: number; readonly thresholdMs: number };
  readonly targets: { readonly ndcgRelativeGain: number; readonly recallMaxRelativeDrop: number };
  readonly met: { readonly ndcg: boolean; readonly recall: boolean; readonly latency: boolean };
  readonly perQuery: ReadonlyArray<{ id: string; ndcgBefore: number; ndcgAfter: number }>;
  readonly notes: readonly string[];
}
