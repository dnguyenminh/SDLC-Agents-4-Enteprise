/**
 * SA4E-461 Wave 2 — Tool-description sync tests (IC-49/IC-50/IC-51, AC2.7).
 *
 * AC2.7: description ↔ code behaviour diff = 0. These contract tests pin
 * the behavioural promises each description makes:
 *  - `mem_search`: hybrid RRF when enabled, fail-closed filters, source
 *    labels, degraded flag, PROJECT_CONTEXT_REQUIRED (never silent empty);
 *  - `kb_graph_query`: RANKED results within the authenticated scope;
 *  - `find_tools`: the declared `threshold` is HONOURED (score filter).
 */
import { describe, it, expect } from 'vitest';
import { TIER1_TOOLS } from '../../memory/definitions/search.js';
import { TOOL_DEFINITIONS } from '../../memory/tool-definitions.js';
import { getKbGraphToolDefinitions } from '../../kb-graph/kb-graph-tool-definitions.js';
import { MemoryToolSearchService } from '../MemoryToolSearchService.js';
import { OrchestrationModule } from '../OrchestrationModule.js';
import type { ToolSearchService } from '../ToolSearchService.js';
import { EmbeddingService } from '../../../engine/parsers/embedding/EmbeddingService.js';
import pino from 'pino';

const silentLogger = pino({ level: 'silent' });

describe('SA4E-461 UT — ToolDescriptionSync (IC-49/AC2.7)', () => {
  it('UT-TDS-01: mem_search description matches the shipped behaviour', () => {
    const def = TIER1_TOOLS.find((t) => t.name === 'mem_search')!;
    // The old description promised "BM25 + vector + graph" while the code
    // was FTS-only — the sync test pins the honest description.
    expect(def.description).toContain('lexical FTS (BM25)');
    expect(def.description).toContain('KB_HYBRID_SEARCH_ENABLED=1');
    expect(def.description).toContain('RRF');
    expect(def.description).toContain('PROJECT_CONTEXT_REQUIRED');
    expect(def.description).toContain('fail-closed');
    // The hybrid-only budget parameter is declared + described.
    expect(def.inputSchema.properties.max_context_tokens).toBeDefined();
  });

  it('UT-TDS-01b: EVERY mem_search definition carries the truthful description (no drift)', () => {
    const defs = [...TIER1_TOOLS, ...TOOL_DEFINITIONS].filter((t) => t.name === 'mem_search');
    expect(defs.length).toBeGreaterThanOrEqual(2);
    for (const def of defs) {
      expect(def.description).toContain('lexical FTS (BM25)');
      expect(def.description).toContain('KB_HYBRID_SEARCH_ENABLED=1');
      expect(def.description).toContain('PROJECT_CONTEXT_REQUIRED');
      expect(def.description).not.toMatch(/^Hybrid search across KB/);
    }
    expect(new Set(defs.map((d) => d.description)).size).toBe(1);
  });
  it('UT-TDS-02: kb_graph_query description discloses ranking + scope (IC-50)', () => {
    const def = getKbGraphToolDefinitions().find((t) => t.name === 'kb_graph_query')!;
    expect(def.description).toContain('RANKED');
    expect(def.description).toContain('token-overlap');
    expect(def.description).toContain('authenticated project scope');
    // FIX-461-01: project_id stays OUT of the input schema.
    expect(def.inputSchema.properties.project_id).toBeUndefined();
  });

  it('UT-TDS-03: find_tools declares threshold (the handler now honours it)', () => {
    const module = new OrchestrationModule(silentLogger);
    const def = module.getToolDefinitions().find((t) => t.name === 'find_tools')!;
    expect(def.inputSchema.properties.threshold).toBeDefined();
  });
});

describe('SA4E-461 UT — find_tools threshold honoured (IC-51/AC2.7)', () => {
  /** A stub service recording the threshold it received. */
  function stubService(received: { threshold?: number }): ToolSearchService {
    return {
      search: async (_q: string, _topK: number, threshold?: number) => {
        received.threshold = threshold;
        return [{ name: 'x', description: 'd', schema: {}, score: 0.9 }];
      },
    };
  }

  it('UT-TDS-04: the handler forwards args.threshold to the service', async () => {
    const received: { threshold?: number } = {};
    const module = new OrchestrationModule(silentLogger);
    module.setToolSearchService(stubService(received));
    const handlers = module.getToolHandlers();
    await handlers.get('find_tools')!({ query: 'x', top_k: 5, threshold: 0.42 });
    expect(received.threshold).toBe(0.42);
  });

  it('UT-TDS-05: a missing/invalid threshold stays undefined (no behaviour change)', async () => {
    const received: { threshold?: number } = {};
    const module = new OrchestrationModule(silentLogger);
    module.setToolSearchService(stubService(received));
    const handlers = module.getToolHandlers();
    await handlers.get('find_tools')!({ query: 'x' });
    expect(received.threshold).toBeUndefined();
    await handlers.get('find_tools')!({ query: 'x', threshold: 'nope' });
    expect(received.threshold).toBeUndefined();
  });

  it('UT-TDS-06: MemoryToolSearchService filters scores below the threshold', async () => {
    // Deterministic embedder (the setBackend DI seam — no ONNX in tests):
    // a row WITHOUT a vector scores 0 + label boost only. 'strong' scores
    // 0.15 (one label-token hit), 'weak' scores 0 — threshold 0.1 keeps the
    // strong row and drops the weak one.
    EmbeddingService.resetForTests();
    EmbeddingService.getInstance().setBackend({
      kind: 'onnx', modelId: 'test-stub',
      generate: async () => new Array<number>(384).fill(0),
    });
    const rows = [
      { name: 'strong', description: 'd', schema_json: '{}', vector: null, labels: 'strong' },
      { name: 'weak', description: 'd', schema_json: '{}', vector: null, labels: 'unrelated' },
    ];
    const adapter = {
      allAsync: async () => rows,
      getEngine: () => 'sqlite',
    } as never;
    const service = new MemoryToolSearchService(adapter, silentLogger);
    const all = await service.search('strong', 10);
    expect(all.map((r) => r.name)).toContain('weak'); // no threshold => both
    const filtered = await service.search('strong', 10, 0.1);
    expect(filtered.map((r) => r.name)).toEqual(['strong']); // weak (0) dropped
  });
});
