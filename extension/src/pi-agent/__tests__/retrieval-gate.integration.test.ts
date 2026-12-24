/**
 * SA4E-472 integration — the gate in front of the real PiSessionFactory (the pre-tool-loop retrieval
 * point) with the settings synced from a fake backend admin config:
 *  - AC-F.1 the node sits before the loop; AC-F.2 SKIP => the retrieval tool is NOT called;
 *  - flag off (backend value) => unchanged behaviour; the 30 s settings cache; safe default on a down backend.
 */
import { describe, it, expect, vi } from 'vitest';
import { PiSessionFactory } from '../session-factory';
import type { ContextRetriever } from '../context-retriever';
import { RetrievalGraderNode } from '../../chat/engine/rag-grader-nodes';
import { AdminConfigGateSettingsSource, toGateConfig } from '../../chat/engine/rag-grader/gate-settings-source';
import { QUESTION, RELEVANT, result, scriptedRetriever } from '../../chat/engine/__tests__/rag-grader.fixtures';

const kbRag = (over: Record<string, unknown> = {}) => ({
  config: { kbRag: {
    selfRagEnabled: true, selfRagRetrieveThreshold: 0.5, selfRagSegmentThreshold: 0.6,
    selfRagMaxRetryRounds: 2, selfRagRetryTokenBudget: 2000, selfRagGraderTimeoutMs: 2000, ...over,
  } },
});
const backend = (payload: unknown, status = 200) => vi.fn(async () => ({
  ok: status === 200, status, json: async () => payload,
}) as unknown as Response);
const sdk = () => ({ SessionManager: { inMemory: vi.fn((cwd: string) => ({ cwd })) }, createAgentSession: vi.fn((c: unknown) => ({ c })) });
const resolver = { resolve: () => '/ws' } as never;

function build(fetchFn: typeof fetch, script = {}) {
  const retriever = scriptedRetriever(script);
  const settings = new AdminConfigGateSettingsSource({ baseUrl: 'http://backend', fetchFn });
  const gate = new RetrievalGraderNode({ retriever, settings });
  const factory = new PiSessionFactory(resolver, retriever as unknown as ContextRetriever, gate);
  return { retriever, factory, fetchFn };
}

describe('Self-RAG gate before the tool loop (PiSessionFactory)', () => {
  it('SKIP: the retrieval tool is not called and no context is attached (AC-F.2)', async () => {
    const { retriever, factory } = build(backend(kbRag()) as never);
    const out = await factory.createSession(sdk() as never, { query: 'hello there' });
    expect(retriever.retrieve).not.toHaveBeenCalled();
    expect(out.context).toBeUndefined();
    expect(out.contextFiles).toEqual([]);
  });
  it('RETRIEVE: relevant context is attached, irrelevant segments dropped (AC-F.3)', async () => {
    const script = { [QUESTION]: result(QUESTION, [['a.ts', RELEVANT, 5], ['b.ts', 'banana smoothie', 5]]) };
    const { retriever, factory } = build(backend(kbRag()) as never, script);
    const out = await factory.createSession(sdk() as never, { query: QUESTION });
    expect(retriever.retrieve).toHaveBeenCalledTimes(1);
    expect(out.contextFiles).toEqual(['a.ts']);
  });
  it('flag off in the backend config screen => every question retrieves, nothing filtered', async () => {
    const script = { 'hello there': result('hello there', [['b.ts', 'banana', 5]]) };
    const { retriever, factory } = build(backend(kbRag({ selfRagEnabled: false })) as never, script);
    const out = await factory.createSession(sdk() as never, { query: 'hello there' });
    expect(retriever.retrieve).toHaveBeenCalledTimes(1);
    expect(out.contextFiles).toEqual(['b.ts']);
  });
  it('backend down or malformed => gate stays off (safe default), warning logged, settings cached 30 s', async () => {
    const down = vi.fn(async () => { throw new Error('ECONNREFUSED'); });
    const src = new AdminConfigGateSettingsSource({ baseUrl: 'http://backend', fetchFn: down as never }, () => 1000);
    expect((await src.get()).enabled).toBe(false);
    await src.get();
    expect(down).toHaveBeenCalledTimes(1);
    const bad = new AdminConfigGateSettingsSource({ baseUrl: 'http://backend', fetchFn: backend({ nope: 1 }) as never });
    expect((await bad.get()).enabled).toBe(false);
    expect(() => toGateConfig({ config: { kbRag: { selfRagEnabled: 'yes' } } })).toThrow();
  });
  it('a change in the admin screen is picked up after the cache TTL, no restart', async () => {
    let enabled = false; let now = 0;
    const fetchFn = vi.fn(async () => ({ ok: true, status: 200, json: async () => kbRag({ selfRagEnabled: enabled }) }) as unknown as Response);
    const src = new AdminConfigGateSettingsSource({ baseUrl: 'http://backend', fetchFn: fetchFn as never }, () => now);
    expect((await src.get()).enabled).toBe(false);
    enabled = true; now = 31_000;
    expect((await src.get()).enabled).toBe(true);
  });
});
