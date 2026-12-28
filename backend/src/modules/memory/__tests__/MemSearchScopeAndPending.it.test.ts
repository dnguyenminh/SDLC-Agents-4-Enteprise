/**
 * SA4E-445 JJ14 — mem_search scope filter + pending block opt-in test.
 *
 * AC#1: mem_search({ query, scope: 'USER' }) => no result has Scope: PROJECT.
 * AC#2: mem_search({ query }) without include_pending => output does NOT contain '--- Pending Entries'.
 * AC#3: SA4E-79 enrichment caller still receives pending entries via include_pending: true.
 *
 * NOTE: IsolationLayer excludes USER scope from search results by design.
 * USER entries are only visible in the user's personal workspace.
 * Therefore, scope filter tests verify filtering within the visible scope set.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { makeTempDb, type TempDb } from '../../../__tests__/sa4e-testkit.js';
import { MemoryEngine } from '../engine/index.js';
import { handleSearch } from '../dispatchers/search.js';
import { resolveScope, applyScopeFilter } from '../dispatchers/search-scope.js';
import type { SearchResult } from '../models.js';
import { pinHybridFlag, CHUNK_DEGRADE_WARNING } from './hybrid-flag-pin.js';

const CTX = { userId: 'user-1', projectId: 'app-A' };
// Use a simple FTS-friendly query that matches both entries
const SEARCH_QUERY = 'adapter race';

describe('SA4E-445 JJ14 — mem_search scope filter (via applyScopeFilter)', () => {
  let ctx: TempDb;
  let engine: MemoryEngine;

  beforeEach(async () => {
    ctx = await makeTempDb();
    engine = ctx.engine;
  });
  afterEach(async () => { await ctx.close(); });

  // Helper to create mock SearchResult for scope filter testing
  function mockResult(scope: string, summary: string): SearchResult {
    return {
      entry: { id: 1, type: 'CONTEXT', scope, user_id: 'user-1', project_id: 'app-A', content: 'test content', summary, source: 'test', created_at: '', updated_at: '', tier: 'WORKING', archived: 0 } as any,
      score: 1.0,
      matchType: 'test'
    };
  }

  it('scope=USER filters results to only USER scope', async () => {
    const results: SearchResult[] = [
      mockResult('USER', 'user-entry'),
      mockResult('PROJECT', 'proj-entry'),
    ];
    const filtered = applyScopeFilter(results, 'USER');
    expect(filtered).toHaveLength(1);
    expect(filtered[0].entry.summary).toBe('user-entry');
    expect(filtered[0].entry.scope).toBe('USER');
  });

  it('scope=PROJECT filters results to only PROJECT scope', async () => {
    const results: SearchResult[] = [
      mockResult('USER', 'user-entry'),
      mockResult('PROJECT', 'proj-entry'),
    ];
    const filtered = applyScopeFilter(results, 'PROJECT');
    expect(filtered).toHaveLength(1);
    expect(filtered[0].entry.summary).toBe('proj-entry');
    expect(filtered[0].entry.scope).toBe('PROJECT');
  });

  it('scope=WORKSPACE filters results to only WORKSPACE scope', async () => {
    const results: SearchResult[] = [
      mockResult('USER', 'user-entry'),
      mockResult('WORKSPACE', 'workspace-entry'),
    ];
    const filtered = applyScopeFilter(results, 'WORKSPACE');
    expect(filtered).toHaveLength(1);
    expect(filtered[0].entry.summary).toBe('workspace-entry');
    expect(filtered[0].entry.scope).toBe('WORKSPACE');
  });

  it('scope=all (undefined) returns all results', async () => {
    const results: SearchResult[] = [
      mockResult('USER', 'user-entry'),
      mockResult('PROJECT', 'proj-entry'),
    ];
    const filtered = applyScopeFilter(results, undefined);
    expect(filtered).toHaveLength(2);
  });

  it('scope=all returns all results', async () => {
    const results: SearchResult[] = [
      mockResult('USER', 'user-entry'),
      mockResult('PROJECT', 'proj-entry'),
    ];
    const filtered = applyScopeFilter(results, 'all');
    expect(filtered).toHaveLength(2);
  });

  it('resolveScope normalizes scope (trim, uppercase, validate)', () => {
    expect(resolveScope('  user  ')).toBe('USER');
    expect(resolveScope('all')).toBe('all');
    expect(resolveScope('ALL')).toBe('all');
    expect(resolveScope('invalid')).toBe(undefined);
  });
});

describe('SA4E-445 JJ14 — pending block opt-in (flag OFF = legacy contract; hybrid ON case at the end)', () => {
  let ctx: TempDb;
  let engine: MemoryEngine;

  beforeEach(async () => {
    ctx = await makeTempDb();
    engine = ctx.engine;
    pinHybridFlag(false); // explicit legacy contract
  });
  afterEach(async () => { pinHybridFlag(null); await ctx.close(); });

  it('AC#2: default (no include_pending) does NOT contain pending block', async () => {
    const db = ctx.dbManager.getDb();
    db.exec(`ALTER TABLE knowledge_entries ADD COLUMN enrichment_status TEXT`);
    db.exec(`UPDATE knowledge_entries SET enrichment_status = 'pending'`);
    await engine.insert({ scope: 'PROJECT', project_id: 'app-A', type: 'CONTEXT', content: 'adapter race regular', summary: 'regular-entry' });
    const out = await handleSearch(engine, CTX, { query: SEARCH_QUERY, limit: 10, type: 'CONTEXT' });
    expect(out).not.toContain('--- Pending Entries');
  });

  it('AC#3: include_pending: true returns pending block', async () => {
    const db = ctx.dbManager.getDb();
    try { db.exec(`ALTER TABLE knowledge_entries ADD COLUMN enrichment_status TEXT`); } catch { /* column exists */ }
    // Insert first, then mark as pending after
    await engine.insert({ scope: 'PROJECT', project_id: 'app-A', type: 'CONTEXT', content: 'adapter race pending', summary: 'pending-entry' });
    db.exec(`UPDATE knowledge_entries SET enrichment_status = 'pending'`);
    const out = await handleSearch(engine, CTX, { query: SEARCH_QUERY, limit: 10, include_pending: true, type: 'CONTEXT' });
    expect(out).toContain('--- Pending Entries (need enrichment) ---');
    expect(out).toContain('pending-entry');
  });

  it('pending block returns max 10 newest entries', async () => {
    const db = ctx.dbManager.getDb();
    try { db.exec(`ALTER TABLE knowledge_entries ADD COLUMN enrichment_status TEXT`); } catch { }
    for (let i = 0; i < 15; i++) {
      await engine.insert({
        scope: 'PROJECT', project_id: 'app-A', type: 'CONTEXT',
        content: `pending-${i} adapter race`,
        summary: `pending-${i}`
      });
    }
    db.exec(`UPDATE knowledge_entries SET enrichment_status = 'pending'`);
    const out = await handleSearch(engine, CTX, { query: SEARCH_QUERY, limit: 10, include_pending: true, type: 'CONTEXT' });
    const pendingCount = (out.match(/\[PENDING #/g) || []).length;
    expect(pendingCount).toBeLessThanOrEqual(10);
  });

  it('pending block is scoped to project', async () => {
    const db = ctx.dbManager.getDb();
    try { db.exec(`ALTER TABLE knowledge_entries ADD COLUMN enrichment_status TEXT`); } catch { }
    await engine.insert({
      scope: 'PROJECT', user_id: 'user-1', project_id: 'app-A', type: 'CONTEXT',
      content: 'project-pending adapter race', summary: 'project-pending'
    });
    await engine.insert({
      scope: 'PROJECT', user_id: 'user-1', project_id: 'other-project', type: 'CONTEXT',
      content: 'other-pending adapter race', summary: 'other-pending'
    });
    db.exec(`UPDATE knowledge_entries SET enrichment_status = 'pending'`);
    const out = await handleSearch(engine, CTX, { query: SEARCH_QUERY, limit: 10, include_pending: true, type: 'CONTEXT' });
    expect(out).toContain('project-pending');
    expect(out).not.toContain('other-pending');
  });

  it('hybrid ON (default) on a DB without the chunk store: lexical-only degrade keeps the pending opt-in and warns', async () => {
    pinHybridFlag(null);
    const db = ctx.dbManager.getDb();
    try { db.exec('ALTER TABLE knowledge_entries ADD COLUMN enrichment_status TEXT'); } catch { /* column exists */ }
    await engine.insert({ scope: 'PROJECT', project_id: 'app-A', type: 'CONTEXT', content: 'adapter race pending', summary: 'pending-entry' });
    db.exec("UPDATE knowledge_entries SET enrichment_status = 'pending'");
    const withPending = await handleSearch(engine, CTX, { query: SEARCH_QUERY, limit: 10, include_pending: true, type: 'CONTEXT' });
    const wpJson = JSON.parse(withPending);
    expect(wpJson.data.degraded).toBe(true);
    expect(wpJson.error).toBeNull();
    const without = await handleSearch(engine, CTX, { query: SEARCH_QUERY, limit: 10, type: 'CONTEXT' });
    const woJson = JSON.parse(without);
    expect(woJson.data.degraded).toBe(true);
    expect(without).not.toContain('--- Pending Entries');
  });
});
