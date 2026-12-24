/** SA4E-470 — models of the offline CRAG evaluation harness (M-470.1..7). */
import { z } from 'zod';
export const CragFixtureSchema = z.object({
  name: z.string(),
  description: z.string(),
  corpusRef: z.string(),
  foreignDoc: z.string(),
  queries: z.array(z.object({ id: z.string(), text: z.string().min(1), relevant: z.array(z.number().int()), rewrite: z.string() })).min(30),
});
export type CragFixture = z.infer<typeof CragFixtureSchema>;
/** One measured question. */
export interface CragEvalRow {
  readonly id: string;
  readonly beforeHit: boolean;
  readonly afterHit: boolean;
  readonly status: 'ok' | 'insufficient';
  readonly hasReason: boolean;
  readonly rewrites: number;
  readonly tokens: number;
  readonly loggedScore: boolean;
  readonly fallbackSteps: number;
  readonly fallbackWithOrigin: number;
  readonly addedMs: number;
  readonly foreignLeak: boolean;
}
/** The report written to documents/SA4E-470/evidence/crag-eval.report.json. */
export interface CragEvalReport {
  readonly fixture: string;
  readonly questions: number;
  readonly settings: { threshold: number; maxRounds: number; tokenBudget: number };
  readonly llm: string;
  readonly metrics: Record<string, unknown>;
  readonly rows: readonly CragEvalRow[];
}
