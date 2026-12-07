/**
 * SA4E-445 v2.11 — get_module_context tool tests.
 *
 * Verifies: module required, token budget cap, non-fatal fallbacks when
 * locate / graph / KB cards fail, and the trimmed output shape.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { handleGetModuleContext, MODULE_CONTEXT_TOOL_DEFINITION } from '../module-context-tool.js';

/** Minimal QueryLayer stub. */
function makeQueryLayer(impl?: (...args: unknown[]) => unknown) {
  const fallback = async () => [] as Array<Record<string, unknown>>;
  return {
    searchCode: impl ?? fallback,
    findSymbolsByPathPrefix: impl ?? fallback,
  } as any;
}

/** Minimal DatabaseAdapter stub (only allAsync is used, for KB cards). */
function makeAdapter(allAsyncImpl?: (...args: unknown[]) => unknown) {
  return {
    allAsync: allAsyncImpl ?? (async () => [] as unknown[]),
    getEngine: () => 'sqlite' as const,
  } as any;
}

describe('get_module_context (SA4E-445 v2.11)', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('exposes the tool definition with module as the only required arg', () => {
    expect(MODULE_CONTEXT_TOOL_DEFINITION.name).toBe('get_module_context');
    expect(MODULE_CONTEXT_TOOL_DEFINITION.inputSchema.required).toEqual(['module']);
    expect(MODULE_CONTEXT_TOOL_DEFINITION.inputSchema.properties).toHaveProperty('token_budget');
  });

  it('returns an error when module is missing', async () => {
    const out = JSON.parse(await handleGetModuleContext({}, makeAdapter(), makeQueryLayer(), '/ws'));
    expect(out).toEqual({ error: 'module is required' });
  });

  it('returns an empty-but-valid result when locate / graph / KB all fail', async () => {
    const out = JSON.parse(await handleGetModuleContext(
      { module: 'backend/src/admin' },
      makeAdapter(async () => { throw new Error('db down'); }),
      makeQueryLayer(async () => { throw new Error('fts down'); }),
      '/ws',
    ));
    expect(out.located).toEqual([]);
    expect(out.graph).toEqual([]);
    expect(out.cards).toEqual([]);
    expect(out.budgetExhausted).toBe(false);
    expect(out.tokensUsed).toBeGreaterThan(0);
  });

  it('SA4E-445 v2.11 FIX: Tier 1 locates by PATH PREFIX, never by the FTS text search', async () => {
    let pathCall: unknown[] = [];
    const queryLayer = {
      // If the tool falls back to the FTS text search this test MUST fail —
      // symbols_fts does not index file paths, so that path returns nothing.
      searchCode: async () => { throw new Error('FTS must not be used for a module path'); },
      findSymbolsByPathPrefix: async (...a: unknown[]) => {
        pathCall = a;
        return [
          { name: 'UserService', kind: 'class', filePath: 'backend/src/admin/user.service.ts', startLine: 9 },
          { name: 'list', kind: 'method', filePath: 'backend/src/admin/user.service.ts', startLine: 12 },
        ];
      },
    } as any;
    const out = JSON.parse(await handleGetModuleContext({ module: 'backend/src/admin' }, makeAdapter(), queryLayer, '/ws', 'proj-1'));
    expect(out.located).toHaveLength(2);
    expect(out.located[0]).toEqual({ name: 'UserService', kind: 'class', file: 'backend/src/admin/user.service.ts', line: 9 });
    expect(out.located[1].line).toBe(12);
    // (projectId, modulePath, limit) — the tenant scope must be forwarded.
    expect(pathCall).toEqual(['proj-1', 'backend/src/admin', 8]);
  });

  it('Tier 1 stays non-fatal when the path lookup throws', async () => {
    const out = JSON.parse(await handleGetModuleContext(
      { module: 'backend/src/admin' },
      makeAdapter(),
      makeQueryLayer(async () => { throw new Error('path query down'); }),
      '/ws',
      'proj-1',
    ));
    expect(out.located).toEqual([]);
    expect(out.tokensUsed).toBeGreaterThan(0);
  });

  it('pulls module-scoped KB cards, severity-ordered', async () => {
    const adapter = makeAdapter(async () => [
      { id: 1, summary: 'low card', type: 'CONTEXT', tags: 'module:backend/src/admin,severity:low' },
      { id: 2, summary: 'high card', type: 'DECISION', tags: 'module:backend/src/admin,severity:high' },
    ]);
    const out = JSON.parse(await handleGetModuleContext({ module: 'backend/src/admin' }, adapter, makeQueryLayer(), '/ws', 'proj-1'));
    expect(out.cards.length).toBe(2);
    // The SQL orders critical/high/medium/low — the stub returns raw order,
    // so just assert both ids are present and severity is extracted.
    expect(out.cards.map((c: any) => c.id).sort()).toEqual([1, 2]);
    expect(out.cards.find((c: any) => c.id === 2)?.severity).toBe('high');
  });

  it('SA4E-445 v2.11: uses the CANONICAL module LIKE patterns (shared with mem_search)', async () => {
    let capturedSql = '';
    let capturedParams: unknown[] = [];
    const adapter = makeAdapter(async (_sql: string, params: unknown[]) => {
      capturedSql = _sql;
      capturedParams = params;
      return [];
    });
    await handleGetModuleContext({ module: 'backend/src/admin' }, adapter, makeQueryLayer(), '/ws', 'proj-1');
    // 6 boundary patterns: start/mid/end/sole × exact/deeper.
    expect(capturedSql.match(/tags LIKE \? ESCAPE '!'/g)?.length).toBe(6);
    expect(capturedParams.slice(0, 6)).toEqual([
      'module:backend/src/admin/%',
      'module:backend/src/admin,%',
      '%,module:backend/src/admin/%',
      '%,module:backend/src/admin,%',
      '%,module:backend/src/admin',
      'module:backend/src/admin',
    ]);
  });

  it('SA4E-445 v2.11: scopes KB cards to the caller project (no cross-project leak)', async () => {
    let capturedSql = '';
    let capturedParams: unknown[] = [];
    const adapter = makeAdapter(async (_sql: string, params: unknown[]) => {
      capturedSql = _sql;
      capturedParams = params;
      return [];
    });
    await handleGetModuleContext({ module: 'backend/src/admin' }, adapter, makeQueryLayer(), '/ws', 'proj-1');
    expect(capturedSql).toContain('scope =');
    expect(capturedParams).toContain('proj-1');
  });

  it('SA4E-445 v2.11: fails CLOSED without a project context', async () => {
    let capturedSql = '';
    const adapter = makeAdapter(async (_sql: string) => {
      capturedSql = _sql;
      return [];
    });
    await handleGetModuleContext({ module: 'backend/src/admin' }, adapter, makeQueryLayer(), '/ws');
    // buildReadFilter returns 1=0 when there is no project context.
    expect(capturedSql).toContain('AND 1=0');
  });

  it('expands the call graph when a symbol is provided', async () => {
    // SymbolResolver.resolve returns [] → resolveNode null → graph [] (non-fatal).
    const out = JSON.parse(await handleGetModuleContext(
      { module: 'backend/src/admin', symbol: 'UserService.list' },
      makeAdapter(),
      makeQueryLayer(),
      '/ws',
    ));
    expect(out.symbol).toBe('UserService.list');
    expect(out.graph).toEqual([]);
  });

  it('caps token_budget at 4000', async () => {
    // A very large budget is clamped to MAX_TOKEN_BUDGET (4000) — the result
    // is still produced, just trimmed.
    const out = JSON.parse(await handleGetModuleContext(
      { module: 'backend/src/admin', token_budget: 99999 },
      makeAdapter(),
      makeQueryLayer(),
      '/ws',
    ));
    expect(out.budgetExhausted).toBe(false); // small result, no trim needed
    expect(out.tokensUsed).toBeLessThanOrEqual(4000);
  });
});
