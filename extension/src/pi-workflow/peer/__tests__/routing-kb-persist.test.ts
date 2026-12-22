/**
 * SA4E-454 — Routing KB Persist spec.
 *
 * A lesson is persisted with the LESSON_LEARNED type and the routing tag set;
 * a near-duplicate (word-token Jaccard ≥ 0.85 on situation + better approach)
 * is SKIPPED; a [SUPERSEDES #<id>] marker is attached ONLY to a real
 * contradiction (same situation ≥ 0.6 with a clearly different better
 * approach < 0.6) — never to unrelated lessons; and every probe mem_search is
 * narrowed by the routing,proven-pattern tags.
 */
import { describe, it, expect } from 'vitest';
import { persistRoutingLesson } from '../routing-kb-persist.js';
import { LESSON, fakeKb, lessonText } from './routing-self-learning.helpers.js';

describe('SA4E-454 routing KB persist', () => {
  it('persists a new lesson with type LESSON_LEARNED + routing tags (no SUPERSEDES)', async () => {
    const kb = fakeKb();

    const id = await persistRoutingLesson(LESSON, 'tab-1', kb.port);

    const ingest = kb.calls.find((c) => c.tool === 'mem_ingest')!;
    expect(id).toBe('L1');
    expect(ingest.args.type).toBe('LESSON_LEARNED');
    expect(ingest.args.tags).toBe('routing,strategy,proven-pattern');
    expect(String(ingest.args.content)).not.toContain('SUPERSEDES');
  });

  it('skips a near-duplicate lesson (Jaccard ≥ 0.85) — no mem_ingest', async () => {
    const kb = fakeKb([{ id: 'L7', content: `${lessonText(LESSON)} today` }]);

    const id = await persistRoutingLesson(LESSON, 'tab-1', kb.port);

    expect(id).toBe('L7');
    expect(kb.calls.some((c) => c.tool === 'mem_ingest')).toBe(false);
  });

  it('same situation + different approach → [SUPERSEDES #<oldId>]', async () => {
    const old = { ...LESSON, betterApproach: 'reboot the machine and retry the install' };
    const kb = fakeKb([{ id: '42', content: lessonText(old) }]);

    await persistRoutingLesson(LESSON, 'tab-1', kb.port);

    const ingest = kb.calls.find((c) => c.tool === 'mem_ingest')!;
    expect(String(ingest.args.content)).toContain('[SUPERSEDES #42]');
  });

  it('unrelated stored lesson (different situation) → NO SUPERSEDES', async () => {
    const unrelated = {
      ...LESSON,
      situation: 'ui checkbox state desyncs after tab switch',
      betterApproach: 're-render on tab focus',
    };
    const kb = fakeKb([{ id: '77', content: lessonText(unrelated) }]);

    await persistRoutingLesson(LESSON, 'tab-1', kb.port);

    const ingest = kb.calls.find((c) => c.tool === 'mem_ingest')!;
    expect(String(ingest.args.content)).not.toContain('SUPERSEDES');
  });

  it('every mem_search (dedup + conflict) carries the routing,proven-pattern tags', async () => {
    const kb = fakeKb();

    await persistRoutingLesson(LESSON, 'tab-1', kb.port);

    const searches = kb.calls.filter((c) => c.tool === 'mem_search');
    expect(searches.length).toBeGreaterThanOrEqual(2); // dedup + conflict probes
    for (const search of searches) expect(search.args.tags).toBe('routing,proven-pattern');
  });

  it('no KB port → skipped (undefined, no call)', async () => {
    expect(await persistRoutingLesson(LESSON, 'tab-1', undefined)).toBeUndefined();
  });
});
