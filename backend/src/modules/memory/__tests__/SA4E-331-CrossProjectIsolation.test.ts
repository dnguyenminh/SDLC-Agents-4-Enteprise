/**
 * SA4E-331 — Security bug fix: Memory Engine project isolation bypass
 * Tests mem_get and mem_search enforce project isolation for PROJECT scoped entries.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { makeTempDb, type TempDb } from '../../../__tests__/sa4e-testkit.js';
import { MemoryEngine } from '../engine/index.js';
import { handleCrud } from '../dispatchers/crud.js';
import { handleSearch } from '../dispatchers/search.js';
import { pinHybridFlag, CHUNK_DEGRADE_WARNING } from './hybrid-flag-pin.js';

describe('SA4E-331 UT — mem_get cross-project access control', () => {
  let ctx: TempDb;
  let engine: MemoryEngine;

  beforeEach(async () => {
    ctx = await makeTempDb();
    engine = ctx.engine;
  });
  afterEach(async () => {
    await ctx.close();
  });

  it('mem_get returns PROJECT entry for same project', async () => {
    const id = await engine.insert({
      content: 'secret project data',
      summary: 'proj secret',
      type: 'CONTEXT',
      scope: 'PROJECT',
      project_id: '22b039993db3',
      user_id: 'user-1',
    });
    const result = await handleCrud(engine, { userId: 'user-1', projectId: '22b039993db3' }, { action: 'get', id });
    expect(result).toContain('proj secret');
    expect(result).toContain(`#${id}`);
  });

  it('mem_get denies PROJECT entry for different project', async () => {
    const id = await engine.insert({
      content: 'secret project data',
      summary: 'proj secret',
      type: 'CONTEXT',
      scope: 'PROJECT',
      project_id: '22b039993db3',
      user_id: 'user-1',
    });
    const result = await handleCrud(engine, { userId: 'user-1', projectId: 'different-project' }, { action: 'get', id });
    expect(result).toBe(`Not found: ${id}`);
  });

  it('mem_get denies PROJECT entry when no scope context (fail closed)', async () => {
    const id = await engine.insert({
      content: 'secret project data',
      summary: 'proj secret',
      type: 'CONTEXT',
      scope: 'PROJECT',
      project_id: '22b039993db3',
      user_id: 'user-1',
    });
    const result = await handleCrud(engine, undefined, { action: 'get', id });
    expect(result).toBe(`Not found: ${id}`);
  });
});

describe('SA4E-331 UT — mem_search cross-project access control (flag OFF = legacy contract; hybrid ON case at the end)', () => {
  let ctx: TempDb;
  let engine: MemoryEngine;

  beforeEach(async () => {
    ctx = await makeTempDb();
    engine = ctx.engine;
    pinHybridFlag(false); // explicit legacy contract
    await engine.insert({
      content: 'project A data',
      summary: 'proj A entry',
      type: 'CONTEXT',
      scope: 'PROJECT',
      project_id: '22b039993db3',
      user_id: 'user-1',
    });
    await engine.insert({
      content: 'project B data',
      summary: 'proj B entry',
      type: 'CONTEXT',
      scope: 'PROJECT',
      project_id: 'other-project',
      user_id: 'user-1',
    });
  });
  afterEach(async () => {
    await ctx.close();
  });

  it('mem_search finds PROJECT entries for same project', async () => {
    const result = await handleSearch(engine, { userId: 'user-1', projectId: '22b039993db3' }, { query: 'project A', limit: 10 });
    expect(result).toContain('proj A entry');
    expect(result).not.toContain('proj B entry');
  });

  it('mem_search does not find PROJECT entries for different project', async () => {
    const result = await handleSearch(engine, { userId: 'user-1', projectId: 'other-project' }, { query: 'project', limit: 10 });
    expect(result).not.toContain('proj A entry');
    expect(result).toContain('proj B entry');
  });

  it('mem_search refuses with PROJECT_CONTEXT_REQUIRED when no project context', async () => {
    // SA4E-461 IC-52 (AC2.8): missing project context is a CALLER error —
    // the structured refusal replaced the ambiguous "No knowledge found".
    // The fail-closed property is UNCHANGED: zero entry data is returned.
    const result = await handleSearch(engine, undefined, { query: 'project A', limit: 10 });
    expect(result).toContain('PROJECT_CONTEXT_REQUIRED');
    expect(result).not.toContain('proj A entry');
    expect(result).not.toContain('proj B entry');
  });

  // Restored from the emptied legacy SA4E31-CrossWorkspaceIsolation.test.ts —
  // its only non-duplicated case: findFiltered enforces project isolation too.
  it('findFiltered respects project isolation (cross-project invisible)', async () => {
    const rows = await engine.findFiltered(undefined, undefined, 50, { userId: 'user-1', projectId: 'other-project' });
    expect(rows.find((r) => r.summary === 'proj A entry')).toBeUndefined();
    expect(rows.find((r) => r.summary === 'proj B entry')).toBeDefined();
  });

  // ── scope='all' regression (D1) ──────────────────────────────────

  it('mem_search scope=all WITH project context returns results (regression: was fail-closed)', async () => {
    const result = await handleSearch(
      engine,
      { userId: 'user-1', projectId: '22b039993db3' },
      { query: 'project A', limit: 10, scope: 'all' },
    );
    expect(result).toContain('Found 1 results');
    expect(result).toContain('proj A entry');
  });

  it('mem_search scope=all does not leak other projects (SA4E-331 preserved)', async () => {
    const result = await handleSearch(
      engine,
      { userId: 'user-1', projectId: 'other-project' },
      { query: 'project', limit: 10, scope: 'all' },
    );
    expect(result).not.toContain('proj A entry');
    expect(result).toContain('proj B entry');
  });

  it('mem_search scope=all without project context stays fail-closed (SA4E-461 IC-52 form)', async () => {
    const result = await handleSearch(engine, undefined, { query: 'project A', limit: 10, scope: 'all' });
    expect(result).toContain('PROJECT_CONTEXT_REQUIRED');
    expect(result).not.toContain('proj A entry');
  });

  it('mem_search scope=all with empty projectId stays fail-closed (SA4E-461 IC-52 form)', async () => {
    const result = await handleSearch(engine, { userId: 'user-1', projectId: '' }, { query: 'project A', limit: 10, scope: 'all' });
    expect(result).toContain('PROJECT_CONTEXT_REQUIRED');
    expect(result).not.toContain('proj A entry');
  });

  it('hybrid ON (default), DB without the chunk store: degrade is lexical-only, warned, and still project-isolated', async () => {
    pinHybridFlag(null);
    const a = await handleSearch(engine, { userId: 'user-1', projectId: '22b039993db3' }, { query: 'project', limit: 10 });
    expect(JSON.parse(a).data.degraded).toBe(true);
    expect(a).toContain('proj A entry');
    expect(a).not.toContain('proj B entry');
    const b = await handleSearch(engine, { userId: 'user-1', projectId: 'other-project' }, { query: 'project', limit: 10, scope: 'all' });
    expect(JSON.parse(b).data.degraded).toBe(true);
    expect(b).toContain('proj B entry');
    expect(b).not.toContain('proj A entry');
  });
});
