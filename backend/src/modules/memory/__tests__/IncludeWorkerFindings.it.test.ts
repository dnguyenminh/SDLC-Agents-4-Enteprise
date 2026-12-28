/**
 * SA4E-468 — IT for the fail-closed `include_worker_findings` flag (AC-B.10/B.11).
 *
 * The flag lifts the WORKER_FINDING exclusion for ONE session only:
 * - without the flag the behaviour is the pre-468 behaviour (bit-for-bit);
 * - with the flag but WITHOUT a session-shaped source_prefix the request is
 *   rejected and NO query reaches the DB;
 * - with the flag AND a session-shaped prefix only that session's rows are
 *   returned, and a WORKER_TASK brief never is.
 *
 * E-6/E-7/E-8/E-9 + IM-3 (the leak test) of the SA4E-468 test matrix.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { makeTempDb, type TempDb } from '../../../__tests__/sa4e-testkit.js';
import { MemoryEngine } from '../engine/index.js';
import { handleSearch } from '../dispatchers/search.js';
import { pinHybridFlag, CHUNK_DEGRADE_WARNING } from './hybrid-flag-pin.js';
import { SqliteDbAdapter } from '../task-queue/SqliteDbAdapter.js';
import { WORKER_FINDING_TYPE, WORKER_TASK_TYPE } from '../search-filters.js';

const CTX = { userId: 'user-1', projectId: 'app-A' };
const SESSION_A = 'worker-findings/11111111-1111-1111-1111-111111111111/';
const SESSION_B = 'worker-findings/22222222-2222-2222-2222-222222222222/';

/** Counts every SELECT the engine issues — proves "0 DB query" on a rejected request. */
class CountingAdapter extends SqliteDbAdapter {
  selects: string[] = [];
  override async allAsync<T>(sql: string, params?: unknown[]): Promise<T[]> {
    this.selects.push(sql);
    return super.allAsync<T>(sql, params);
  }
}

describe('SA4E-468 IT — include_worker_findings (fail-closed, session-scoped)', () => {
  let ctx: TempDb;
  let adapter: CountingAdapter;
  let engine: MemoryEngine;

  beforeEach(async () => {
    ctx = await makeTempDb();
    adapter = new CountingAdapter(ctx.dbManager.getDb());
    engine = new MemoryEngine(adapter);
    pinHybridFlag(false); // explicit legacy contract (hybrid ON cases below pin the default)
    const base = { scope: 'PROJECT', user_id: 'user-1', project_id: 'app-A' } as const;
    await engine.insert({ ...base, content: 'adapter race normal', summary: 'normal', type: 'ERROR_PATTERN', source: 'ticket/SA4E-1' });
    await engine.insert({ ...base, content: 'adapter race finding', summary: 'wf-a', type: WORKER_FINDING_TYPE, source: `${SESSION_A}r1/dev-agent/backend` });
    await engine.insert({ ...base, content: 'adapter race finding', summary: 'wf-b', type: WORKER_FINDING_TYPE, source: `${SESSION_B}r1/dev-agent/backend` });
    await engine.insert({ ...base, content: 'adapter race finding', summary: 'wt-a', type: WORKER_TASK_TYPE, source: `${SESSION_A}r1/dev-agent/brief` });
    await engine.insert({ ...base, content: 'zephyrmarker payload', summary: 'secret-b', type: WORKER_FINDING_TYPE, source: `${SESSION_B}r1/qa-agent/secret` });
  });
  afterEach(async () => { pinHybridFlag(null); await ctx.close(); });

  /** The `source` of every row printed by the dispatcher. */
  const sourcesOf = (out: string): string[] => [...out.matchAll(/Source: (\S+)/g)].map((m) => m[1]);

  it('E-6: without the flag WORKER_FINDING and WORKER_TASK stay excluded', async () => {
    const out = await handleSearch(engine, CTX, { query: 'adapter race' });
    expect(out).toContain('normal');
    expect(out).not.toContain('wf-a');
    expect(out).not.toContain('wf-b');
    expect(out).not.toContain('wt-a');
  });

  it('E-7: the flag without a source_prefix is rejected and issues 0 DB queries', async () => {
    const before = adapter.selects.length;
    const out = await handleSearch(engine, CTX, { query: 'adapter race', include_worker_findings: true });
    expect(out).toBe('Error: include_worker_findings requires source_prefix (e.g. "worker-findings/<sessionId>/")');
    expect(adapter.selects.length).toBe(before);
  });

  it('E-8: the flag with a malformed prefix is rejected and issues 0 DB queries', async () => {
    const before = adapter.selects.length;
    const out = await handleSearch(engine, CTX, {
      query: 'adapter race', include_worker_findings: true, source_prefix: 'worker-findings/not-a-uuid/',
    });
    expect(out).toBe('Error: include_worker_findings requires a session-shaped source_prefix (worker-findings|worker-verdicts|temp-kb)/<uuid>/');
    expect(adapter.selects.length).toBe(before);
  });

  it('E-9: the flag with a session prefix returns ONLY that session and never a WORKER_TASK', async () => {
    const out = await handleSearch(engine, CTX, {
      query: 'adapter race', include_worker_findings: true, source_prefix: SESSION_A,
    });
    const sources = sourcesOf(out);
    expect(sources.length).toBeGreaterThan(0);
    for (const source of sources) expect(source.startsWith(SESSION_A)).toBe(true);
    expect(out).toContain('WORKER_FINDING');
    expect(out).not.toContain('WORKER_TASK');
    expect(out).not.toContain('wt-a');
    expect(out).not.toContain('wf-b');
  });

  it('IM-3: no cross-session leak — (a) no prefix is rejected, (b) session A never returns session B rows', async () => {
    const rejected = await handleSearch(engine, CTX, { query: 'adapter race', include_worker_findings: true });
    expect(rejected.startsWith('Error:')).toBe(true);

    const out = await handleSearch(engine, CTX, {
      query: 'zephyrmarker', include_worker_findings: true, source_prefix: SESSION_A,
    });
    expect(sourcesOf(out)).toEqual([]);
    expect(out).not.toContain(SESSION_B);
    expect(out).not.toContain('secret-b');
  });

  it('E-6/E-9 with hybrid ON (default), DB without the chunk store: lexical-only degrade, warned, same exclusion + session scoping', async () => {
    pinHybridFlag(null);
    const plain = await handleSearch(engine, CTX, { query: 'adapter race' });
    const plainJson = JSON.parse(plain);
    expect(plainJson.data.degraded).toBe(true);
    expect(plain).toContain('normal');
    for (const hidden of ['wf-a', 'wf-b', 'wt-a']) expect(plain).not.toContain(hidden);
    const scoped = await handleSearch(engine, CTX, { query: 'adapter race', include_worker_findings: true, source_prefix: SESSION_A });
    const scopedJson = JSON.parse(scoped);
    expect(scopedJson.data.degraded).toBe(true);
    for (const r of scopedJson.data.results) {
      if (typeof r.source === 'string' && r.source.startsWith('worker-findings/')) {
        expect(r.source.startsWith(SESSION_A)).toBe(true);
      }
    }
    expect(scoped).not.toContain('wf-b');
    expect(scoped).not.toContain('wt-a');
  });
});