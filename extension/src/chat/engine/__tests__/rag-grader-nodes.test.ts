/**
 * SA4E-472 unit tests — necessity scoring decision matrix (AC-F.2), segment scoring (AC-F.3),
 * bounded retry (AC-F.4), fail-open (BR-472-10) and log redaction (AC-F.6).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { RetrievalGraderNode } from '../rag-grader-nodes';
import { scoreRetrievalNecessity } from '../rag-grader/necessity-scorer';
import { scoreSegments, filterSegments } from '../rag-grader/segment-scorer';
import { RetrievalGateMetrics, hashQuery } from '../rag-grader/decision-log';
import { logger } from '../../../logger';
import { QUESTION, RELEVANT, result, scriptedRetriever, settings } from './rag-grader.fixtures';

describe('necessity scorer (AC-F.2 decision matrix)', () => {
  it.each([
    ['hello there', 'skip'], ['thanks', 'skip'], ['read file src/a.ts', 'skip'],
    ['implement a function that adds', 'skip'], ['what is the cache ttl', 'retrieve'],
    ['how does login work', 'retrieve'], ['explain the retry logic', 'retrieve'],
    ['write a function using the documentation example', 'retrieve'],
  ])('%s => %s', (query, expected) => {
    const score = scoreRetrievalNecessity(query);
    expect(score).toBeGreaterThanOrEqual(0);
    expect(score).toBeLessThanOrEqual(1);
    expect(score >= 0.5 ? 'retrieve' : 'skip').toBe(expected);
  });
  it('is deterministic and bounded for extreme input', () => {
    expect(scoreRetrievalNecessity('x'.repeat(5000))).toBe(scoreRetrievalNecessity('x'.repeat(5000)));
    expect(scoreRetrievalNecessity('what is the documentation example function guide')).toBe(1);
  });
});

describe('segment scoring (AC-F.3)', () => {
  const files = result(QUESTION, [['a.ts', RELEVANT, 10], ['b.ts', 'unrelated banana smoothie', 10]]);
  it('scores in [0,1] and drops the irrelevant segment', () => {
    const scores = scoreSegments(QUESTION, files, 0.6);
    expect(scores.map((s) => s.included)).toEqual([true, false]);
    scores.forEach((s) => expect(s.relevanceScore >= 0 && s.relevanceScore <= 1).toBe(true));
    const kept = filterSegments(files, scores);
    expect(kept.contextFiles.map((f) => f.path)).toEqual(['a.ts']);
    expect(kept.totalTokens).toBe(10);
  });
  it('SEC-328-01: the path name alone never makes a segment relevant', () => {
    const gamed = result(QUESTION, [['cache-ttl-expiry-seconds.ts', 'nothing here', 5]]);
    expect(scoreSegments(QUESTION, gamed, 0.6)[0].included).toBe(false);
  });
});

describe('RetrievalGraderNode', () => {
  beforeEach(() => vi.restoreAllMocks());
  it('flag off = plain retrieval, no record, unfiltered', async () => {
    const retriever = scriptedRetriever({ [QUESTION]: result(QUESTION, [['b.ts', 'banana', 3]]) });
    const node = new RetrievalGraderNode({ retriever, settings: settings({ enabled: false }) });
    const out = await node.run({ query: QUESTION });
    expect(out.record).toBeUndefined();
    expect(out.result?.contextFiles).toHaveLength(1);
  });
  it('retry is bounded by rounds (AC-F.4)', async () => {
    const retriever = scriptedRetriever({ [QUESTION]: result(QUESTION, [['b.ts', 'banana', 1]]) });
    const rewrite = vi.fn(async (q: string) => `${q} again`);
    const node = new RetrievalGraderNode({ retriever, settings: settings({ maxRetryRounds: 2 }), rewrite });
    const out = await node.run({ query: QUESTION });
    expect(out.decision).toBe('RETRIEVE_THEN_RETRY');
    expect(out.record?.retryCount).toBe(2);
    expect(out.record?.stopReason).toBe('max_rounds');
    expect(rewrite).toHaveBeenCalledTimes(2);
    expect(retriever.retrieve).toHaveBeenCalledTimes(3);
  });
  it('retry is bounded by the token budget (AC-F.4)', async () => {
    const q2 = `${QUESTION} again`;
    const retriever = scriptedRetriever({
      [QUESTION]: result(QUESTION, [['b.ts', 'banana', 1]]), [q2]: result(q2, [['c.ts', 'kiwi', 900]]),
    });
    const node = new RetrievalGraderNode({
      retriever, settings: settings({ maxRetryRounds: 5, retryTokenBudget: 500 }), rewrite: async (q) => `${q} again`.slice(0, q2.length),
    });
    const out = await node.run({ query: QUESTION });
    expect(out.record?.stopReason).toBe('budget_exhausted');
    expect(out.record?.retryCount).toBe(1);
  });
  it('a rewrite that finds relevant context stops with success', async () => {
    const better = 'cache ttl expiry seconds';
    const retriever = scriptedRetriever({
      [QUESTION]: result(QUESTION, [['b.ts', 'banana', 1]]), [better]: result(better, [['a.ts', RELEVANT, 5]]),
    });
    const node = new RetrievalGraderNode({ retriever, settings: settings(), rewrite: async () => better });
    const out = await node.run({ query: QUESTION });
    expect(out.record?.stopReason).toBe('success');
    expect(out.result?.contextFiles.map((f) => f.path)).toEqual(['a.ts']);
  });
  it('a missing rewrite function stops the retry with rewrite_failed', async () => {
    const retriever = scriptedRetriever({ [QUESTION]: result(QUESTION, [['b.ts', 'banana', 1]]) });
    const out = await new RetrievalGraderNode({ retriever, settings: settings() }).run({ query: QUESTION });
    expect(out.record?.stopReason).toBe('rewrite_failed');
    expect(out.record?.retryCount).toBe(0);
  });
  it('fail-open: a grader timeout retrieves normally (BR-472-10)', async () => {
    const retriever = scriptedRetriever({ [QUESTION]: result(QUESTION, [['a.ts', RELEVANT, 5]]) });
    const node = new RetrievalGraderNode({ retriever, settings: settings({ graderTimeoutMs: 50 }) });
    vi.spyOn(await import('../rag-grader/necessity-scorer'), 'scoreRetrievalNecessity').mockImplementation(() => { throw new Error('boom'); });
    const out = await node.run({ query: QUESTION });
    expect(out.decision).toBe('RETRIEVE');
    expect(out.record?.failOpen).toBe(true);
    expect(out.result?.contextFiles).toHaveLength(1);
  });
  it('log redaction: the record and the log line hold the hash, never the question or segment text (AC-F.6)', async () => {
    const info = vi.spyOn(logger, 'info').mockImplementation(() => undefined);
    const secret = 'what is the password hunter2 for cache ttl';
    const retriever = scriptedRetriever({ [secret]: result(secret, [['a.ts', 'hunter2 cache ttl password', 5]]) });
    const out = await new RetrievalGraderNode({ retriever, settings: settings() }).run({ query: secret });
    const logged = JSON.stringify([out.record, info.mock.calls]);
    expect(logged).not.toContain('hunter2');
    expect(out.record?.queryHash).toBe(hashQuery(secret));
  });
  it('false-block-rate: a skipped session that later retrieves counts once', async () => {
    const metrics = new RetrievalGateMetrics();
    const node = new RetrievalGraderNode({ retriever: scriptedRetriever({}), settings: settings(), metrics });
    await node.run({ query: 'hello there', sessionId: 's1' });
    await node.run({ query: 'thanks', sessionId: 's2' });
    metrics.noteRetrievalToolCall('s1');
    metrics.noteRetrievalToolCall('s1');
    expect(metrics.snapshot()).toMatchObject({ skips: 2, falseBlocks: 1, falseBlockRate: 0.5 });
  });
});
