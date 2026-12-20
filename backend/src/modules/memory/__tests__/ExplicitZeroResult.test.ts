/**
 * SA4E-461 Wave 2 — Explicit zero-result tests (IC-52, AC2.8, TC-19).
 *
 * A call WITHOUT project context must return a structured, recognizable
 * error (PROJECT_CONTEXT_REQUIRED) — never the ambiguous "No knowledge
 * found" that a caller cannot distinguish from a valid empty result set.
 * A call WITH project context on an empty corpus keeps the valid zero-result
 * shape (results = [], no error).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { makeTempDb, type TempDb } from '../../../__tests__/sa4e-testkit.js';
import { MemoryEngine } from '../engine/index.js';
import { handleSearch } from '../dispatchers/search.js';

describe('SA4E-461 UT — ExplicitZeroResult (IC-52/AC2.8)', () => {
  let ctx: TempDb;
  let engine: MemoryEngine;

  beforeEach(async () => {
    ctx = await makeTempDb();
    engine = ctx.engine;
  });
  afterEach(async () => { await ctx.close(); });

  it('UT-EZR-01: missing scopeCtx => PROJECT_CONTEXT_REQUIRED (not a silent zero)', async () => {
    const result = await handleSearch(engine, undefined, { query: 'anything', limit: 10 });
    const envelope = JSON.parse(result);
    expect(envelope.data).toBeNull();
    expect(envelope.error.code).toBe('PROJECT_CONTEXT_REQUIRED');
    expect(envelope.error.message).toContain('caller error');
  });

  it('UT-EZR-02: empty projectId => PROJECT_CONTEXT_REQUIRED (fail-closed gate)', async () => {
    const result = await handleSearch(
      engine, { userId: 'user-1', projectId: '' }, { query: 'anything', limit: 10 },
    );
    const envelope = JSON.parse(result);
    expect(envelope.error.code).toBe('PROJECT_CONTEXT_REQUIRED');
  });

  it('UT-EZR-03: valid project context + empty corpus => valid zero-result (legacy shape)', async () => {
    // No entries seeded — the search runs and reports the valid zero-result.
    const result = await handleSearch(
      engine, { userId: 'user-1', projectId: 'proj-ezr' }, { query: 'anything', limit: 10 },
    );
    expect(result).toContain('No knowledge found');
    expect(result).not.toContain('PROJECT_CONTEXT_REQUIRED');
  });

  it('UT-EZR-04: the refusal carries NO entry data (fail-closed preserved)', async () => {
    await engine.insert({
      content: 'secret proj data', summary: 'secret', type: 'CONTEXT',
      scope: 'PROJECT', project_id: 'proj-other', user_id: 'user-1',
    });
    const result = await handleSearch(engine, undefined, { query: 'secret', limit: 10 });
    expect(result).not.toContain('secret');
    expect(result).toContain('PROJECT_CONTEXT_REQUIRED');
  });
});
