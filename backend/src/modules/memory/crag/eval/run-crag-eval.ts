/**
 * SA4E-470 AC-D.9 — offline CRAG evaluation (M-470.1..M-470.7). Seeds the 40-document Vietnamese corpus
 * (+ one document of another project) with chunks + vectors in an in-memory SQLite KB, then per question compares
 * the plain hybrid KB search (before) with the corrective pipeline over the same search (after). The LLM is a fake that returns the
 * fixture rewrite (stated in the report). Numbers are reported as measured; nothing is tuned to pass.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import { MemoryEngine } from '../../engine/core.js';
import { HybridSearchService, type EmbeddingSeam } from '../../engine/hybrid/HybridSearchService.js';
import { seedEvalCorpus } from '../../rerank/eval/run-rerank-eval.js';
import { makeHybridDb } from '../../engine/hybrid/__tests__/hybrid-test-fixtures.js';
import { percentile } from '../../rerank/eval/recall.js';
import { CorrectiveRetrievalService } from '../CorrectiveRetrievalService.js';
import { defaultFallbackChain } from '../FallbackChain.js';
import { QueryRewriter } from '../QueryRewriter.js';
import { toItem } from '../crag-search.js';
import type { LLMClient } from '../../generation/LLMClient.js';
import type { CragOutcome, CragSettings } from '../models/CragTypes.js';
import { CragFixtureSchema, type CragEvalReport, type CragEvalRow, type CragFixture } from './models/CragEvalTypes.js';
const PROJECT = 'proj-crag-eval';
const FOREIGN_ID = 999;
const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
/** Load the fixture + its corpus. */
export function loadCragFixture(): { fixture: CragFixture; corpus: { id: number; text: string }[] } {
  const fixture = CragFixtureSchema.parse(JSON.parse(readFileSync(here('./fixtures/vi-crag-30.json'), 'utf8')));
  const corpus = JSON.parse(readFileSync(here(`./fixtures/${fixture.corpusRef}`), 'utf8')).corpus as { id: number; text: string }[];
  return { fixture, corpus };
}
/** Fake LLM: answers the rewrite prompt with the fixture rewrite of the current question. */
function fakeLlm(rewrite: () => string): LLMClient {
  return { complete: async () => ({ content: rewrite(), model: 'fake', usage: undefined }) } as unknown as LLMClient;
}
interface Ctx { hybrid: HybridSearchService; db: SqliteAdapter; settings: CragSettings }
const search = async (c: Ctx, q: string) => (await c.hybrid.search({ query: q, scopeCtx: { userId: 'eval', projectId: PROJECT }, limit: 10 })).results;
async function measureOne(c: Ctx, q: CragFixture['queries'][number]): Promise<CragEvalRow> {
  const t0 = Date.now();
  const before = (await search(c, q.text)).map((r) => r.entry.id);
  const plainMs = Date.now() - t0;
  const svc = new CorrectiveRetrievalService({
    retrieve: async (text) => (await search(c, text)).map(toItem),
    rewriter: new QueryRewriter(fakeLlm(() => q.rewrite)), fallbacks: defaultFallbackChain(c.db, PROJECT, 10),
  }, c.settings);
  const t1 = Date.now();
  const out = await svc.run(q.text);
  return row(q, before, out, Date.now() - t1 - plainMs);
}
function row(q: CragFixture['queries'][number], before: number[], out: CragOutcome, addedMs: number): CragEvalRow {
  const after = out.items.map((i) => i.entryId);
  const rel = new Set(q.relevant);
  const fb = out.trace.filter((t) => t.stage === 'fallback');
  const outOfScope = rel.size === 0;
  return {
    id: q.id, status: out.status, rewrites: out.rewrites, tokens: out.tokensUsed, addedMs: Math.max(0, addedMs),
    beforeHit: outOfScope ? before.length === 0 : before.some((id) => rel.has(id)),
    afterHit: outOfScope ? out.status === 'insufficient' : after.some((id) => id !== undefined && rel.has(id)),
    hasReason: out.status === 'ok' || (Boolean(out.reason) && out.sourcesTried.length > 0),
    loggedScore: out.trace.length > 0 && out.trace.every((t) => Number.isFinite(t.score)),
    fallbackSteps: fb.length, fallbackWithOrigin: fb.filter((t) => Boolean(t.origin)).length,
    foreignLeak: after.includes(FOREIGN_ID),
  };
}
const pct = (n: number, d: number) => (d === 0 ? 100 : Math.round((n / d) * 1000) / 10);
function metrics(rows: CragEvalRow[], s: CragSettings) {
  const fbSteps = rows.reduce((a, r) => a + r.fallbackSteps, 0);
  return {
    'M-470.1_evaluation_coverage_pct': pct(rows.filter((r) => r.loggedScore).length, rows.length),
    'M-470.2_correct_rate_pct': { before: pct(rows.filter((r) => r.beforeHit).length, rows.length), after: pct(rows.filter((r) => r.afterHit).length, rows.length) },
    'M-470.3_silent_empty': rows.filter((r) => !r.hasReason).length,
    'M-470.4_loop': { maxRewritesObserved: Math.max(...rows.map((r) => r.rewrites)), configuredMax: s.maxRounds, budgetViolations: rows.filter((r) => r.tokens > s.tokenBudget).length },
    'M-470.5_added_latency_ms': { p50: percentile(rows.map((r) => r.addedMs), 50), p95: percentile(rows.map((r) => r.addedMs), 95) },
    'M-470.6_fallback_observability_pct': pct(rows.reduce((a, r) => a + r.fallbackWithOrigin, 0), fbSteps),
    'M-470.7_cross_project_results': rows.filter((r) => r.foreignLeak).length,
  };
}
/** Run the evaluation. */
export async function runCragEval(embedder: EmbeddingSeam, settings: CragSettings = { threshold: 0.35, maxRounds: 2, tokenBudget: 1200 }): Promise<CragEvalReport> {
  const { fixture, corpus } = loadCragFixture();
  const db = await makeHybridDb();
  try {
    await seedEvalCorpus(db, corpus, embedder, PROJECT);
    await seedEvalCorpus(db, [{ id: FOREIGN_ID, text: fixture.foreignDoc }], embedder, 'proj-foreign');
    const ctx: Ctx = { hybrid: new HybridSearchService({ db, engine: new MemoryEngine(db), embedder }), db, settings };
    const rows: CragEvalRow[] = [];
    for (const q of fixture.queries) rows.push(await measureOne(ctx, q));
    return { fixture: fixture.name, questions: rows.length, settings, llm: 'fake (fixture rewrites)', metrics: metrics(rows, settings), rows };
  } finally {
    await db.disconnect();
  }
}
