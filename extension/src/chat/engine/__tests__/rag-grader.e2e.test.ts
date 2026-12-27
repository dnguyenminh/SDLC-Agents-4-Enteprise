/**
 * SA4E-472 E2E (fake LLM, no network): question -> gate (settings synced from a fake backend admin
 * config) -> first retrieval scores low -> the fake LLM rewrites the query -> second retrieval finds the
 * relevant file -> context handed to the session; the full decision log is checked (AC-F.4, AC-F.6).
 */
import { describe, it, expect, vi } from 'vitest';
import { PiSessionFactory } from '../../../pi-agent/session-factory';
import type { ContextRetriever } from '../../../pi-agent/context-retriever';
import { RetrievalGraderNode } from '../rag-grader-nodes';
import { AdminConfigGateSettingsSource } from '../rag-grader/gate-settings-source';
import { logger } from '../../../logger';
import { QUESTION, RELEVANT, result, scriptedRetriever } from './rag-grader.fixtures';

/** Scripted LLM: the only prompt it understands is a rewrite request. */
const fakeLlm = { complete: vi.fn(async (prompt: string) => (prompt.includes('Rewrite') ? 'cache ttl expiry seconds' : '')) };

const config = { config: { kbRag: {
  selfRagEnabled: true, selfRagRetrieveThreshold: 0.5, selfRagSegmentThreshold: 0.6,
  selfRagMaxRetryRounds: 2, selfRagRetryTokenBudget: 2000, selfRagGraderTimeoutMs: 2000,
} } };

describe('Self-RAG gate E2E (fake LLM)', () => {
  it('low first score -> LLM rewrite -> relevant retrieval -> logged decision', async () => {
    const info = vi.spyOn(logger, 'info').mockImplementation(() => undefined);
    const retriever = scriptedRetriever({
      [QUESTION]: result(QUESTION, [['noise.ts', 'banana smoothie', 4]]),
      'cache ttl expiry seconds': result('x', [['cache.ts', RELEVANT, 6]]),
    });
    const fetchFn = vi.fn(async () => ({ ok: true, status: 200, json: async () => config }) as unknown as Response);
    const gate = new RetrievalGraderNode({
      retriever,
      settings: new AdminConfigGateSettingsSource({ baseUrl: 'http://backend', fetchFn: fetchFn as never }),
      rewrite: (q) => fakeLlm.complete(`Rewrite this search query: ${q}`),
    });
    const sdk = { SessionManager: { inMemory: () => ({}) }, createAgentSession: (c: unknown) => c };
    const factory = new PiSessionFactory({ resolve: () => '/ws' } as never, retriever as unknown as ContextRetriever, gate);

    const session = await factory.createSession(sdk as never, { query: QUESTION });

    expect(session.contextFiles).toEqual(['cache.ts']);
    expect(fakeLlm.complete).toHaveBeenCalledTimes(1);
    const logged = info.mock.calls.map((c) => c[1] as Record<string, unknown>).find((d) => d?.decision);
    expect(logged).toMatchObject({ decision: 'RETRIEVE_THEN_RETRY', retryCount: 1, stopReason: 'success', failOpen: false });
    expect(JSON.stringify(logged)).not.toContain(QUESTION);
    expect(gate.metrics.snapshot().decisions).toBe(1);
  });
});
