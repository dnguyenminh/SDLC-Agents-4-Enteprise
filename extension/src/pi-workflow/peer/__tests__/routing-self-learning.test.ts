/**
 * SA4E-454 — Self-Learning Routing spec (KB recall + the end-to-end loop).
 *
 * Recall: the KB lessons are injected into the router prompt ahead of the
 * decision; the ACCUMULATED token cost of the injected lessons never exceeds
 * the decider's budget; an offline/timing-out KB fails open to [] (it must
 * never break the turn).
 *
 * Loop: turn 1 debates an uncertain routing, the debate distils a lesson and
 * persists it to the KB; turn 2's recall surfaces that lesson in the prompt —
 * the routing knowledge survives across turns (the point of self-learning).
 *
 * The debate and persist behaviours live in their own specs
 * (routing-debate.test.ts / routing-kb-persist.test.ts); shared fakes and
 * fixtures live in ./routing-self-learning.helpers.ts.
 */
import { describe, it, expect, vi } from 'vitest';
import type { LlmMessage } from '../../../mcp/llm-provider';
import { recallRoutingLessons } from '../routing-kb-recall.js';
import { decideStrategy } from '../strategy-decider.js';
import { DIRECT_HIGH, LESSON, LOW_DELEGATE, fakeKb, fakeProvider, lessonText } from './routing-self-learning.helpers.js';

/** The typed accessor for the messages captured by the fake provider. */
function chatMessages(provider: ReturnType<typeof fakeProvider>): LlmMessage[] {
  return (provider.chat as unknown as { mock: { calls: LlmMessage[][] } }).mock.calls[0]![0];
}

describe('SA4E-454 routing KB recall', () => {
  it('no KB port or throwing KB → [] (fail-open)', async () => {
    expect(await recallRoutingLessons('task')).toEqual([]);
    const broken = { callTool: async () => { throw new Error('backend down'); } };
    expect(await recallRoutingLessons('task', undefined, 500, broken)).toEqual([]);
  });

  it('injects recalled lessons into the router prompt via decideStrategy', async () => {
    const kb = fakeKb([{ id: 'L9', content: lessonText(LESSON) }]);
    const provider = fakeProvider([DIRECT_HIGH]);

    await decideStrategy(provider, 'fix the build', 'backend/', { kb: kb.port });

    const search = kb.calls.find((c) => c.tool === 'mem_search')!;
    expect(search.args.type).toBe('LESSON_LEARNED');
    expect(search.args.tags).toBe('routing,proven-pattern');
    const user = chatMessages(provider)[1]!.content as string;
    expect(user).toContain('Routing precedents from KB:');
    expect(user).toContain(LESSON.situation);
  });

  it('caps the ACCUMULATED lesson tokens at budgetTokens (Σ ≤ budget)', async () => {
    // 3 lessons × 400 chars = 100 tokens each; budget 250 fits only 2 (Σ = 200).
    // The old per-lesson filter would have returned all 3 (Σ = 300 > 250).
    const kb = fakeKb([1, 2, 3].map((i) => ({ id: `L${i}`, content: 'x'.repeat(400) })));

    const lessons = await recallRoutingLessons('task', undefined, 250, kb.port);

    const total = lessons.reduce((sum, l) => sum + Math.ceil(l.content.length / 4), 0);
    expect(lessons).toHaveLength(2);
    expect(total).toBeLessThanOrEqual(250);
  });

  it('fails open to [] on KB timeout (no throw, no leaked timer)', async () => {
    vi.useFakeTimers();
    try {
      const hanging = { callTool: () => new Promise<string>(() => {}) };
      const pending = expect(recallRoutingLessons('task', undefined, 500, hanging)).resolves.toEqual([]);
      await vi.advanceTimersByTimeAsync(3100);
      await pending;
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('SA4E-454 self-learning loop (end-to-end, mocked)', () => {
  it('turn 1 debate → lesson persisted → turn 2 recall injects it into the prompt', async () => {
    const kb = fakeKb();
    const consensus = JSON.stringify({
      strategy: 'delegate',
      reason: 'verified',
      scopes: ['backend/src'],
      mode: 'blocking',
      roles: ['dev-agent'],
      confidence: 'high',
      lesson: LESSON,
    });

    // Turn 1: the initial reply is explicitly uncertain → the debate distils a
    // lesson → the fire-and-forget persist lands in the fake KB.
    await decideStrategy(fakeProvider([LOW_DELEGATE, consensus]), 'fix the windows build', 'backend/', {
      kb: kb.port,
      source: 'tab-1',
    });
    await vi.waitFor(() => expect(kb.entries).toHaveLength(1));

    // Turn 2: the recall must surface the persisted lesson in the prompt.
    const provider2 = fakeProvider([DIRECT_HIGH]);
    await decideStrategy(provider2, 'fix the windows build again', 'backend/', { kb: kb.port, source: 'tab-1' });

    const user = chatMessages(provider2)[1]!.content as string;
    expect(user).toContain('Routing precedents from KB:');
    expect(user).toContain(LESSON.situation);
    expect(user).toContain(LESSON.betterApproach);
  });
});
