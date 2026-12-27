/** SA4E-470 — models of the corrective RAG (CRAG) pipeline. */
/** Where a result came from (logged for every round, AC-D.4). */
export type CragOrigin = 'kb_semantic' | 'search_symbols' | 'kb_graph_query';
/** One retrieved item, already masked and scope-filtered by its source. */
export interface CragItem {
  readonly id: string;
  readonly type: string;
  readonly summary: string;
  readonly content: string;
  readonly source: string;
  readonly score: number;
  readonly origin: CragOrigin;
  /** KB entry id when origin = kb_semantic (feeds evidence ids / access counters). */
  readonly entryId?: number;
}
/** Verdict of the retrieval evaluator (AC-D.1). */
export interface CragEvaluation {
  readonly score: number;
  readonly sufficient: boolean;
  /** Query key terms absent from every retrieved text (drives the rewrite prompt). */
  readonly missingTerms: readonly string[];
}
/** One logged step of the pipeline (AC-D.5: every round is logged). Never holds query text. */
export interface CragTraceEntry {
  readonly step: number;
  readonly stage: 'primary' | 'rewrite' | 'fallback';
  readonly origin: CragOrigin;
  readonly hits: number;
  readonly score: number;
  readonly accepted: boolean;
  readonly tokens: number;
}
/** Final CRAG result. `items` is empty when status = insufficient (no guessing, AC-D.6). */
export interface CragOutcome {
  readonly status: 'ok' | 'insufficient';
  readonly items: readonly CragItem[];
  readonly score: number;
  readonly trace: readonly CragTraceEntry[];
  readonly sourcesTried: readonly CragOrigin[];
  readonly tokensUsed: number;
  readonly rewrites: number;
  /** Concrete reason when insufficient (AC-D.3). */
  readonly reason?: string;
  /** "không đủ dữ liệu" when insufficient. */
  readonly label?: string;
}
/** A fallback source beyond the KB semantic search (AC-D.4 order). */
export interface FallbackLink {
  readonly name: Exclude<CragOrigin, 'kb_semantic'>;
  run(query: string): Promise<CragItem[]>;
}
/** The label returned instead of guessing when nothing relevant was found. */
export const CRAG_INSUFFICIENT_LABEL = 'không đủ dữ liệu';
/** Settings of one CRAG run (resolved from kbRag by the caller). */
export interface CragSettings {
  readonly threshold: number;
  readonly maxRounds: number;
  readonly tokenBudget: number;
}
