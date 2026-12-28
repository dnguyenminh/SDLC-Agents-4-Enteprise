/**
 * SA4E-445 — KB search filters against real SQLite: WORKER_FINDING entries
 * are hidden from normal searches, visible when asked for explicitly, and
 * narrowable by source prefix and exact tags (incl. LIKE-wildcard escaping).
 *
 * SA4E-445 Z5: the delegated task briefs (`WORKER_TASK`) are hidden the same
 * way — a brief is an internal artefact of one delegation round.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { makeTempDb, type TempDb } from '../../../__tests__/sa4e-testkit.js';
import { MemoryEngine } from '../engine/index.js';
import { handleSearch } from '../dispatchers/search.js';
import { WORKER_FINDING_TYPE, WORKER_TASK_TYPE, parseSearchFilters } from '../search-filters.js';

const CTX = { userId: 'user-1', projectId: 'app-A' };

describe('SA4E-445 IT — WORKER_FINDING type + source/tag filters', () => {
  let ctx: TempDb;
  let engine: MemoryEngine;

  beforeEach(async () => {
    ctx = await makeTempDb();
    engine = ctx.engine;
    const base = { scope: 'PROJECT', user_id: 'user-1', project_id: 'app-A' } as const;
    await engine.insert({ ...base, content: 'adapter race finding', summary: 'normal', type: 'ERROR_PATTERN', source: 'ticket/SA4E-1', tags: 'db' });
    await engine.insert({ ...base, content: 'adapter race finding', summary: 'wf-s1', type: WORKER_FINDING_TYPE, source: 'worker-findings/s1/r1/dev-agent/backend', tags: 'worker-findings,dev-agent,round-1' });
    await engine.insert({ ...base, content: 'adapter race finding', summary: 'wf-s1-qa', type: WORKER_FINDING_TYPE, source: 'worker-findings/s1/r2/qa-agent/e2e', tags: 'worker-findings,qa-agent,round-2' });
    await engine.insert({ ...base, content: 'adapter race finding', summary: 'wf-s10', type: WORKER_FINDING_TYPE, source: 'worker-findings/s10/r1/dev-agent/x', tags: 'worker-findings,dev-agent-x' });
    // SA4E-445 Z5: the persisted OUTBOUND task brief of one delegated worker.
    await engine.insert({ ...base, content: 'adapter race finding', summary: 'wt-s1', type: WORKER_TASK_TYPE, source: 'worker-tasks/p1/r1/dev-agent/abc12345', tags: 'worker-tasks,dev-agent,round-1' });
  });
  afterEach(async () => { await ctx.close(); });

  const summaries = async (type?: string, filters?: Parameters<MemoryEngine['search']>[5]) =>
    (await engine.search('adapter race', 20, undefined, type, CTX, filters)).map((r) => r.entry.summary).sort();

  it('hides WORKER_FINDING from searches without an explicit type', async () => {
    expect(await summaries()).toEqual(['normal']);
  });

  it('returns WORKER_FINDING only when that type is requested', async () => {
    expect(await summaries(WORKER_FINDING_TYPE)).toEqual(['wf-s1', 'wf-s1-qa', 'wf-s10']);
  });

  it('narrows by source prefix without matching sibling sessions', async () => {
    expect(await summaries(WORKER_FINDING_TYPE, { sourcePrefix: 'worker-findings/s1/' })).toEqual(['wf-s1', 'wf-s1-qa']);
  });

  it('matches tags exactly (dev-agent ≠ dev-agent-x) and requires ALL tags', async () => {
    expect(await summaries(WORKER_FINDING_TYPE, { tags: ['dev-agent'] })).toEqual(['wf-s1']);
    expect(await summaries(WORKER_FINDING_TYPE, { tags: ['worker-findings', 'round-2'] })).toEqual(['wf-s1-qa']);
  });

  it('escapes LIKE wildcards in the source prefix', async () => {
    expect(await summaries(WORKER_FINDING_TYPE, { sourcePrefix: 'worker-findings/s_/' })).toEqual([]);
  });

  it('handleSearch applies type, source_prefix and tags and prints Source', async () => {
    const out = await handleSearch(engine, CTX, {
      query: 'adapter race', type: 'worker_finding', source_prefix: 'worker-findings/s1/', tags: 'qa-agent',
    });
    const parsed = JSON.parse(out);
    expect(parsed.data.results.map((r: any) => r.summary)).toContain('wf-s1-qa');
    expect(parsed.data.results.map((r: any) => r.summary)).not.toContain('wf-s1');
    expect(parsed.data.results.map((r: any) => r.source)).toContain('worker-findings/s1/r2/qa-agent/e2e');
    expect(out).not.toContain('Pending Entries');
  });

  it('pending-enrichment block (opt-in) never lists WORKER_FINDING entries', async () => {
    const db = ctx.dbManager.getDb();
    try { db.exec(`ALTER TABLE knowledge_entries ADD COLUMN enrichment_status TEXT`); } catch { /* column exists */ }
    db.exec(`UPDATE knowledge_entries SET enrichment_status = 'pending'`);
    // SA4E-445 JJ14: pending block is opt-in via include_pending: true
    const out = await handleSearch(engine, CTX, { query: 'adapter race', include_pending: true });
    expect(out).not.toContain('worker-findings/');
  });

  it('handleSearch without type keeps WORKER_FINDING hidden', async () => {
    const out = await handleSearch(engine, CTX, { query: 'adapter race' });
    expect(out).toContain('normal');
    expect(out).not.toContain('wf-s1');
  });

  it('SA4E-445 Z5: hides WORKER_TASK from searches without an explicit type', async () => {
    expect(await summaries()).toEqual(['normal']);
    const out = await handleSearch(engine, CTX, { query: 'adapter race' });
    expect(out).not.toContain('wt-s1');
  });

  it('SA4E-445 Z5: returns WORKER_TASK only when that type is requested', async () => {
    expect(await summaries(WORKER_TASK_TYPE)).toEqual(['wt-s1']);
    const out = await handleSearch(engine, CTX, { query: 'adapter race', type: 'worker_task' });
    const parsed = JSON.parse(out);
    expect(parsed.data.results.map((r: any) => r.summary)).toContain('wt-s1');
    expect(parsed.data.results.map((r: any) => r.source)).toContain('worker-tasks/p1/r1/dev-agent/abc12345');
  });

  it('SA4E-445 Z5: the pending-enrichment block (opt-in) never lists a WORKER_TASK brief', async () => {
    const db = ctx.dbManager.getDb();
    try { db.exec(`ALTER TABLE knowledge_entries ADD COLUMN enrichment_status TEXT`); } catch { /* column exists */ }
    db.exec(`UPDATE knowledge_entries SET enrichment_status = 'pending'`);
    // SA4E-445 JJ14: pending block is opt-in via include_pending: true
    const out = await handleSearch(engine, CTX, { query: 'adapter race', include_pending: true });
    expect(out).not.toContain('worker-tasks/');
  });

  it('regression: the scope OR-group no longer bypasses AND filters (archived / tier)', async () => {
    const id = await engine.insert({ scope: 'PROJECT', user_id: 'user-1', project_id: 'app-A', content: 'adapter race archived', summary: 'archived', type: 'ERROR_PATTERN' });
    ctx.dbManager.getDb().prepare('UPDATE knowledge_entries SET archived = 1 WHERE id = ?').run(id);
    expect(await summaries()).toEqual(['normal']);
    expect((await engine.search('adapter race', 20, 'NO_SUCH_TIER', undefined, CTX)).length).toBe(0);
  });

  it('parseSearchFilters normalizes tags and rejects empty values', () => {
    // v2.11: module is undefined by default in the parsed filters.
    expect(parseSearchFilters({ tags: ' a, ,b ' })).toMatchObject({
      type: undefined,
      filters: { sourcePrefix: undefined, tags: ['a', 'b'], module: undefined },
    });
    expect(parseSearchFilters({ source_prefix: '' })).toHaveProperty('error');
  });

  it('SA4E-445 v2.11: parseSearchFilters normalizes the module path (prefix, case, backslash)', () => {
    expect(parseSearchFilters({ module: 'Backend\\Src\\Admin/' })).toMatchObject({
      type: undefined,
      filters: { sourcePrefix: undefined, tags: undefined, module: 'backend/src/admin' },
    });
    // "." is dropped (no module filter); '' is rejected by the min(1) schema.
    const dot = parseSearchFilters({ module: '.' });
    if (!('error' in dot)) expect(dot.filters.module).toBeUndefined();
    expect(parseSearchFilters({ module: '' })).toHaveProperty('error');
  });
});
