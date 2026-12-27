/**
 * SA4E-469 AC-C.1..C.4 — offline evaluation of the reranker: seeds the fixture corpus (real entries,
 * chunks and vectors) in an in-memory SQLite, runs every question through HybridSearchService with the
 * reranker off (RRF order) and on, and reports NDCG@10, recall@10 and rerank latency.
 * Targets (BR-W3-09): NDCG@10 relative gain >= 10%, recall@10 drop <= 2%, p95 below the documented threshold.
 * The report states honestly whether each target was met; assertions are never lowered.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { setKbRagForTest } from '../../../../config/kb-rag/kb-rag-store.js';
import type { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import { MemoryEngine } from '../../engine/core.js';
import { HybridSearchService, type EmbeddingSeam } from '../../engine/hybrid/HybridSearchService.js';
import { makeHybridDb } from '../../engine/hybrid/__tests__/hybrid-test-fixtures.js';
import { setRerankScorerForTest } from '../hybrid-rerank.js';
import type { RerankScorer } from '../models/RerankTypes.js';
import { ndcgAtK } from './ndcg.js';
import { mean, percentile, recallAtK, relativeChange } from './recall.js';
import { RerankFixtureSchema, type RerankEvalReport, type RerankFixture } from './models/EvalTypes.js';
const PROJECT = 'proj-rerank-eval';
/** Documented latency threshold of the rerank stage (AC-C.4): p95 of one rerank (<= 50 candidates, CPU, q8). */
export const RERANK_P95_THRESHOLD_MS = 2500;
const FIXTURE = fileURLToPath(new URL('./fixtures/vi-paraphrase-30.json', import.meta.url));
/** Load and validate the fixture. */
export function loadFixture(path = FIXTURE): RerankFixture {
  return RerankFixtureSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
}
const hash = (s: string) => (s + '0'.repeat(64)).replace(/[^0-9a-f]/g, 'a').slice(0, 64);
/** Seed a corpus: entry + chunk + vector per document (vectors from the supplied embedder). Shared with the CRAG eval. */
export async function seedEvalCorpus(db: SqliteAdapter, corpus: RerankFixture['corpus'], embedder: EmbeddingSeam, project = PROJECT): Promise<void> {
  for (const d of corpus) {
    const { vector, modelId } = await embedder.generateEmbeddingDetailed(d.text);
    await db.runAsync(
      `INSERT INTO knowledge_entries (id, content, summary, type, tier, scope, project_id, user_id, tags)
       VALUES (?, ?, ?, 'CONTEXT', 'WORKING', 'PROJECT', ?, 'eval', '')`, [d.id, d.text, d.text.slice(0, 80), project]);
    await db.runAsync(
      `INSERT INTO knowledge_chunk (id, entry_id, source_file_path, page, heading_path, chunk_index, token_count,
         content_hash, type, tier, scope, project_id, actor, actor_source, trust_tier, body)
       VALUES (?, ?, ?, 1, 'H', 0, 10, ?, 'CONTEXT', 'WORKING', 'PROJECT', ?, 'eval', 'explicit', 'trusted', ?)`,
      [d.id, d.id, `eval/${d.id}.md`, hash(`c${d.id}`), project, d.text]);
    await db.runAsync(
      `INSERT INTO knowledge_chunk_vector (chunk_id, embedding, model, dimensions, content_hash, backend_kind,
         needs_reindex, provenance_source, provenance_confidence, actor, actor_source, project_id)
       VALUES (?, ?, ?, 384, ?, 'onnx', 0, 'chunk_ingest', 'verified_recompute', 'eval', 'explicit', ?)`,
      [d.id, Buffer.from(new Float32Array(vector).buffer), modelId, hash(`v${d.id}`), project]);
  }
}
interface Run { ids: number[]; rerankMs: number }
async function ask(service: HybridSearchService, text: string): Promise<Run> {
  const res = await service.search({ query: text, scopeCtx: { userId: 'eval', projectId: PROJECT }, limit: 10 });
  return { ids: res.results.map((r) => r.entry.id), rerankMs: res.rerank?.elapsedMs ?? 0 };
}
/** Inputs of one evaluation. */
export interface EvalInput { readonly scorer: RerankScorer; readonly embedder: EmbeddingSeam; readonly modelId: string; readonly fixture?: RerankFixture }
/** Run the evaluation and build the report. */
export async function runRerankEval(input: EvalInput): Promise<RerankEvalReport> {
  const fixture = input.fixture ?? loadFixture();
  const db = await makeHybridDb();
  try {
    await seedEvalCorpus(db, fixture.corpus, input.embedder);
    const service = new HybridSearchService({ db, engine: new MemoryEngine(db as never), embedder: input.embedder });
    return await measure(service, fixture, input);
  } finally {
    setKbRagForTest(null);
    setRerankScorerForTest(undefined);
    await db.disconnect();
  }
}
async function measure(service: HybridSearchService, f: RerankFixture, input: EvalInput): Promise<RerankEvalReport> {
  const rows: { id: string; nb: number; na: number; rb: number; ra: number; ms: number }[] = [];
  for (const q of f.queries) {
    const rel = new Set(q.relevant);
    setKbRagForTest({ rerankerEnabled: 'false' });
    const before = await ask(service, q.text);
    setKbRagForTest({ rerankerEnabled: 'true', rerankerCacheTtlSec: '0' });
    setRerankScorerForTest(input.scorer);
    const after = await ask(service, q.text);
    rows.push({ id: q.id, nb: ndcgAtK(before.ids, rel), na: ndcgAtK(after.ids, rel), rb: recallAtK(before.ids, rel), ra: recallAtK(after.ids, rel), ms: after.rerankMs });
  }
  return buildReport(f, input.modelId, rows);
}
function buildReport(f: RerankFixture, modelId: string, rows: { id: string; nb: number; na: number; rb: number; ra: number; ms: number }[]): RerankEvalReport {
  const nb = mean(rows.map((r) => r.nb)); const na = mean(rows.map((r) => r.na));
  const rb = mean(rows.map((r) => r.rb)); const ra = mean(rows.map((r) => r.ra));
  const p95 = percentile(rows.map((r) => r.ms), 95);
  const ndcgGain = relativeChange(nb, na); const recallChange = relativeChange(rb, ra);
  const targets = { ndcgRelativeGain: 0.1, recallMaxRelativeDrop: 0.02 };
  return {
    fixture: f.name, queries: rows.length, modelId,
    ndcg10: { before: nb, after: na, relativeChange: ndcgGain },
    recall10: { before: rb, after: ra, relativeChange: recallChange },
    rerankLatencyMs: { p50: percentile(rows.map((r) => r.ms), 50), p95, thresholdMs: RERANK_P95_THRESHOLD_MS },
    targets,
    met: { ndcg: ndcgGain >= targets.ndcgRelativeGain, recall: recallChange >= -targets.recallMaxRelativeDrop, latency: p95 <= RERANK_P95_THRESHOLD_MS },
    perQuery: rows.map((r) => ({ id: r.id, ndcgBefore: r.nb, ndcgAfter: r.na })),
    notes: [],
  };
}
