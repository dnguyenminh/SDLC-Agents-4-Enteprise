/**
 * SA4E-470 unit — every branch of the corrective pipeline (AC-D.8): accept, rewrite, round bound,
 * token-budget stop, LLM error, fallback order + per-link logging, failing link, exhausted -> "không đủ
 * dữ liệu" with reason + sources (AC-D.3/D.6), composite order kept (AC-D.7), scores logged without the
 * query text (AC-D.1), evaluator rules.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
const logs = vi.hoisted(() => ({ info: vi.fn(), error: vi.fn(), warn: vi.fn() }));
vi.mock('pino', () => {
  const fake: Record<string, unknown> = { ...logs, debug: vi.fn(), trace: vi.fn(), fatal: vi.fn() };
  fake.child = () => fake;
  return { default: () => fake, pino: () => fake };
});
import { CorrectiveRetrievalService } from '../CorrectiveRetrievalService.js';
import { QueryRewriter } from '../QueryRewriter.js';
import { evaluateRetrieval, NO_OVERLAP_CAP } from '../RetrievalEvaluator.js';
import { CRAG_INSUFFICIENT_LABEL, type CragItem, type FallbackLink } from '../models/CragTypes.js';
import type { LLMClient } from '../../generation/LLMClient.js';
const Q = 'chính sách sao lưu cơ sở dữ liệu';
const item = (id: string, text: string, origin: CragItem['origin'] = 'kb_semantic', score = 0.5): CragItem =>
  ({ id, type: 'CONTEXT', summary: text, content: text, source: `${id}.md`, score, origin, entryId: origin === 'kb_semantic' ? Number(id) : undefined });
const GOOD = [item('1', 'chính sách sao lưu cơ sở dữ liệu chạy mỗi đêm'), item('2', 'sao lưu giữ ba mươi ngày')];
const llm = (reply: string | (() => Promise<string>)): LLMClient & { complete: ReturnType<typeof vi.fn> } =>
  ({ complete: vi.fn(async () => ({ content: typeof reply === 'string' ? reply : await reply() })) }) as never;
const link = (name: FallbackLink['name'], items: CragItem[] | Error): FallbackLink & { run: ReturnType<typeof vi.fn> } =>
  ({ name, run: vi.fn(async () => { if (items instanceof Error) throw items; return items; }) });
const S = { threshold: 0.35, maxRounds: 2, tokenBudget: 1200 };
const svc = (retrieve: (q: string) => Promise<CragItem[]>, l: LLMClient | null, fallbacks: FallbackLink[] = [], s = S) =>
  new CorrectiveRetrievalService({ retrieve, rewriter: new QueryRewriter(l), fallbacks }, s);
beforeEach(() => { logs.info.mockClear(); logs.error.mockClear(); logs.warn.mockClear(); });
describe('SA4E-470 corrective retrieval branches', () => {
  it('accept: a relevant primary result is returned without rewrite or fallback', async () => {
    const l = llm('x'); const sym = link('search_symbols', []);
    const out = await svc(async () => GOOD, l, [sym]).run(Q);
    expect(out).toMatchObject({ status: 'ok', rewrites: 0, sourcesTried: ['kb_semantic'] });
    expect(l.complete).not.toHaveBeenCalled();
    expect(sym.run).not.toHaveBeenCalled();
  });
  it('rewrite: an irrelevant primary result is rewritten and the rewrite round is logged', async () => {
    const retrieve = vi.fn(async (q: string) => (q === 'sao lưu đêm' ? GOOD : [item('9', 'giao diện tối')]));
    const out = await svc(retrieve, llm('sao lưu đêm')).run(Q);
    expect(out).toMatchObject({ status: 'ok', rewrites: 1 });
    expect(out.trace.map((t) => t.stage)).toEqual(['primary', 'rewrite']);
    expect(out.trace[1].tokens).toBeGreaterThan(0);
  });
  it('D.5 rounds bounded by cragMaxRounds', async () => {
    let n = 0; const l = llm(async () => `câu khác ${++n}`);
    const out = await svc(async () => [], l, [], { ...S, maxRounds: 2 }).run(Q);
    expect(l.complete).toHaveBeenCalledTimes(2);
    expect(out.rewrites).toBe(2);
    expect(logs.warn).toHaveBeenCalledWith(expect.objectContaining({ maxRounds: 2 }), expect.stringContaining('max rounds'));
  });
  it('D.5 the token budget stops further rewrite calls', async () => {
    const l = llm('dài '.repeat(1500));
    await svc(async () => [], l, [], { ...S, maxRounds: 5, tokenBudget: 500 }).run(Q);
    expect(l.complete).toHaveBeenCalledTimes(1);
    expect(logs.warn).toHaveBeenCalledWith(expect.anything(), expect.stringContaining('token budget'));
  });
  it('no LLM / LLM error: goes to the fallback chain, error logged', async () => {
    const sym = link('search_symbols', GOOD.map((g) => ({ ...g, origin: 'search_symbols' as const })));
    const out = await svc(async () => [], llm(async () => { throw new Error('llm down'); }), [sym]).run(Q);
    expect(out.status).toBe('ok');
    expect(logs.error).toHaveBeenCalledWith(expect.anything(), expect.stringContaining('rewrite failed'));
  });
  it('D.4 fallback order search_symbols -> kb_graph_query, each logged with its source', async () => {
    const sym = link('search_symbols', []);
    const graph = link('kb_graph_query', GOOD.map((g) => ({ ...g, origin: 'kb_graph_query' as const })));
    const out = await svc(async () => [], null, [sym, graph]).run(Q);
    expect(out.status).toBe('ok');
    expect(out.sourcesTried).toEqual(['kb_semantic', 'search_symbols', 'kb_graph_query']);
    expect(sym.run.mock.invocationCallOrder[0]).toBeLessThan(graph.run.mock.invocationCallOrder[0]);
    expect(logs.info.mock.calls.map((c) => c[0].origin)).toEqual(['kb_semantic', 'search_symbols', 'kb_graph_query']);
  });
  it('a failing link is logged and the chain continues', async () => {
    const graph = link('kb_graph_query', GOOD.map((g) => ({ ...g, origin: 'kb_graph_query' as const })));
    const out = await svc(async () => [], null, [link('search_symbols', new Error('index down')), graph]).run(Q);
    expect(out.status).toBe('ok');
    expect(logs.error).toHaveBeenCalledWith(expect.objectContaining({ origin: 'search_symbols' }), expect.any(String));
  });
  it('D.3/D.6 exhausted: "không đủ dữ liệu", no items, concrete reason + sources tried', async () => {
    const out = await svc(async () => [item('9', 'giao diện tối')], null, [link('search_symbols', []), link('kb_graph_query', [])]).run(Q);
    expect(out).toMatchObject({ status: 'insufficient', label: CRAG_INSUFFICIENT_LABEL, items: [] });
    expect(out.sourcesTried).toEqual(['kb_semantic', 'search_symbols', 'kb_graph_query']);
    expect(out.reason).toMatch(/threshold 0\.35/);
  });
  it('D.7 KB hits keep the composite order and stay ahead of fallback hits', async () => {
    const kb = [item('1', 'sao lưu cơ sở dữ liệu', 'kb_semantic', 0.9), item('2', 'chính sách sao lưu', 'kb_semantic', 0.4)];
    const out = await svc(async () => kb, null).run(Q);
    expect(out.items.map((i) => i.id)).toEqual(['1', '2']);
  });
  it('D.1 every step logs its score; the query text is never logged', async () => {
    await svc(async () => [], llm('khác'), [link('search_symbols', [])]).run(Q);
    expect(logs.info.mock.calls.every((c) => typeof c[0].score === 'number')).toBe(true);
    expect(JSON.stringify(logs.info.mock.calls)).not.toContain(Q);
  });
});
describe('SA4E-470 retrieval evaluator', () => {
  it('no key-term overlap caps the score below the threshold', () => {
    const ev = evaluateRetrieval(Q, [item('9', 'giao diện tối '.repeat(30)), item('8', 'phông chữ '.repeat(30))], 0.35);
    expect(ev.score).toBeLessThanOrEqual(NO_OVERLAP_CAP);
    expect(ev.sufficient).toBe(false);
  });
  it('overlap + coverage passes and missing terms are reported', () => {
    const ev = evaluateRetrieval(Q, GOOD, 0.35);
    expect(ev.sufficient).toBe(true);
    expect(ev.score).toBeGreaterThanOrEqual(0.35);
    expect(Array.isArray(ev.missingTerms)).toBe(true);
  });
});

describe('SA4E-470 hybrid failure is surfaced, not "no data" (B1-1)', () => {
  it('UT: a primary retrieval error propagates and no rewrite/fallback runs', async () => {
    const l = llm('x'); const sym = link('search_symbols', GOOD);
    const boom = new Error('HYBRID_ALL_LEGS_FAILED');
    await expect(svc(async () => { throw boom; }, l, [sym]).run(Q)).rejects.toBe(boom);
    expect(l.complete).not.toHaveBeenCalled();
    expect(sym.run).not.toHaveBeenCalled();
  });
});
