/**
 * SA4E-411 Wave 3 (Gap #3: SA4E-418, SA4E-420, SA4E-426) — Unit & integration tests:
 *  1) 5 CORE_ENGINE_TOOLS allowed in tool-loadout across roles + phase priority
 *  2) TOOL_ALLOWLIST permits all 5 core tools (direct & chained)
 *  3) bridge-execute-handler auto-injects pinned { session_id, index_snapshot_id }
 *     before validateParams() and rejects SNAPSHOT_MISMATCH on drift
 *  4) engine-context.ts fetches RepoMap (≤ min(1500, floor(staticBudget*0.25))),
 *     preserves INV-2 parity (gateFiles == agentsFilesOverride), and fails open offline
 *  5) composition root resolveChatEngineSessionConfig wires backend URL + auth token
 */

import { describe, it, expect, vi } from 'vitest';
import {
  buildSessionToolLoadout,
  CORE_ENGINE_TOOLS,
  nameTools,
} from '../tool-loadout.js';
import { TOOL_ALLOWLIST, isCoreEngineTool } from '../extensions/tool-definitions.js';
import { createExecuteHandler } from '../extensions/bridge-execute-handler.js';
import { compressPrompt } from '../prompt-compressor.js';
import type { EngineSessionClientConfig, EngineSessionPin } from '../engine-session-client.js';
import type { McpBridge } from '../../mcp/mcp-bridge';
import {
  ENGINE_REPO_MAP_VIRTUAL_FILE,
  applyEngineContextFilesOverride,
  buildEngineContextFiles,
  initEngineContext,
  resolveRepoMapTokenBudget,
} from '../../pi-workflow/session-host/engine-context.js';
import { resolveChatEngineSessionConfig } from '../../chat-panel/chat-panel-provider/engine-factory.js';

const PIN: EngineSessionPin = {
  sessionId: 'sess-pin-1',
  repositoryId: 'repo-1',
  commitId: 'abc123',
  indexSnapshotId: 'snap-pin-1',
  runId: 'run-1',
};

const jsonRes = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('SA4E-411 Wave 3 — Core Engine Tool Loadout & Allowlist (SA4E-420)', () => {
  const EXPECTED = ['search_symbols', 'get_file_skeleton', 'read_code_block', 'query_call_graph', 'get_repo_map'];

  it('exports the 5 CORE_ENGINE_TOOLS and allows all 5 across DEV/SA/TA/QA/BA/Security/DevOps/SM', () => {
    expect([...CORE_ENGINE_TOOLS]).toEqual(EXPECTED);
    const roles = ['DEV', 'SA', 'TA', 'QA', 'BA', 'Security', 'DevOps', 'SM'];
    for (const role of roles) {
      const res = buildSessionToolLoadout({ role, mcpTools: nameTools(CORE_ENGINE_TOOLS) });
      for (const tool of EXPECTED) expect(res.loadout).toContain(tool);
    }
  });

  it('prioritizes CORE_ENGINE_TOOLS under schema cap in design, implementation, and testing phases', () => {
    for (const phase of ['design', 'implementation', 'testing']) {
      const res = buildSessionToolLoadout({
        role: 'DEV',
        phase,
        schemaTokenCap: 300,
        coreTools: [{ name: 'read', schemaTokens: 0 }],
        discoveryTools: [],
        mcpTools: [
          { name: 'mem_search', schemaTokens: 200 },
          { name: 'search_symbols', schemaTokens: 250 },
        ],
      });
      expect(res.loadout).toContain('search_symbols');
      expect(res.loadout).not.toContain('mem_search');
    }
  });

  it('includes all 5 CORE_ENGINE_TOOLS in TOOL_ALLOWLIST while excluding discovery tools', () => {
    for (const tool of EXPECTED) {
      expect(TOOL_ALLOWLIST.has(tool)).toBe(true);
      expect(isCoreEngineTool(tool)).toBe(true);
    }
    expect(TOOL_ALLOWLIST.has('find_tools')).toBe(false);
    expect(TOOL_ALLOWLIST.has('execute_dynamic_tool')).toBe(false);
  });
});

describe('SA4E-411 Wave 3 — Bridge Auto-Pin & Drift Guard (SA4E-420/426)', () => {
  const pinnedSchema = { required: ['session_id', 'index_snapshot_id', 'query'] };

  it('auto-injects missing session_id and index_snapshot_id BEFORE validateParams() for core tools', async () => {
    const callTool = vi.fn().mockResolvedValue({ hits: [] });
    const bridge = { callTool } as unknown as McpBridge;
    const handler = createExecuteHandler(bridge, 'search_symbols', pinnedSchema, {
      serverManager: {} as never,
      getEnginePin: () => PIN,
      auditLog: vi.fn(),
    });
    const res = await handler('tc-1', { query: 'auth' });
    expect(res.details && 'success' in res.details && res.details.success).toBe(true);
    expect(callTool).toHaveBeenCalledWith('search_symbols', {
      query: 'auth',
      session_id: PIN.sessionId,
      index_snapshot_id: PIN.indexSnapshotId,
    });
  });

  it('rejects early with SNAPSHOT_MISMATCH when caller passes a drifted index_snapshot_id', async () => {
    const callTool = vi.fn();
    const audit = vi.fn();
    const bridge = { callTool } as unknown as McpBridge;
    const handler = createExecuteHandler(bridge, 'read_code_block', { required: ['session_id', 'index_snapshot_id'] }, {
      serverManager: {} as never,
      getEnginePin: () => PIN,
      auditLog: audit,
    });
    const res = await handler('tc-2', { file_path: 'src/a.ts', index_snapshot_id: 'snap-OTHER' });
    expect(callTool).not.toHaveBeenCalled();
    expect(res.content[0].text).toContain('SNAPSHOT_MISMATCH');
    expect(res.details).toMatchObject({ error: 'SNAPSHOT_MISMATCH', expected: PIN.indexSnapshotId, actual: 'snap-OTHER' });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ toolName: 'read_code_block', decision: 'denied' }));
  });

  it('auto-injects pin on dynamic-chained core tool and fails open when pin is absent', async () => {
    const callTool = vi.fn().mockResolvedValue({ ok: true });
    const bridge = { callTool } as unknown as McpBridge;
    const chained = createExecuteHandler(bridge, 'execute_dynamic_tool', { required: ['tool_name'] }, {
      serverManager: {} as never,
      allowDynamicChaining: true,
      getEnginePin: () => PIN,
      auditLog: vi.fn(),
    });
    const ok = await chained('tc-3', { tool_name: 'get_repo_map', arguments: { token_budget: 1200 } });
    expect(ok.details && 'success' in ok.details && ok.details.success).toBe(true);
    expect(callTool).toHaveBeenCalledWith('execute_dynamic_tool', {
      tool_name: 'get_repo_map',
      arguments: { token_budget: 1200, session_id: PIN.sessionId, index_snapshot_id: PIN.indexSnapshotId },
    });

    const noPin = createExecuteHandler(bridge, 'search_symbols', pinnedSchema, {
      serverManager: {} as never,
      getEnginePin: () => undefined,
    });
    const invalid = await noPin('tc-4', { query: 'auth' });
    expect(invalid.details?.error).toBe('validation');
  });
});

describe('SA4E-411 Wave 3 — RepoMap Prompt Injection, INV-2 Parity & Composition Root (SA4E-418)', () => {
  it('caps RepoMap token budget at min(1500, floor(staticBudget * 0.25)) and keeps INV-2 parity', async () => {
    expect(resolveRepoMapTokenBudget(4000)).toBe(1000);
    expect(resolveRepoMapTokenBudget(20000)).toBe(1500);
    expect(resolveRepoMapTokenBudget(0)).toBe(0);

    const bodies: Array<Record<string, unknown>> = [];
    const repoMapText = '[REPOSITORY_MAP]\nsrc/a.ts: fnA\nsrc/b.ts: fnB';
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.body) bodies.push(JSON.parse(String(init.body)));
      if (url.endsWith('/api/engine/sessions')) return jsonRes(201, { data: PIN, error: null });
      if (url.endsWith('/api/engine/runs')) return jsonRes(201, { data: { runId: 'run-1', sessionId: PIN.sessionId, status: 'RUNNING' }, error: null });
      return jsonRes(200, { data: { map: repoMapText, tokenCount: 42, fileCount: 2, truncated: false }, error: null });
    }) as unknown as typeof fetch;

    const cfg: EngineSessionClientConfig = { baseUrl: 'http://127.0.0.1:48721', fetchFn };
    const ctx = await initEngineContext(cfg, 20000);
    expect(ctx.pin?.sessionId).toBe(PIN.sessionId);
    expect(ctx.contextFiles).toEqual([{ path: ENGINE_REPO_MAP_VIRTUAL_FILE, content: repoMapText }]);
    expect(bodies[2]).toMatchObject({ session_id: PIN.sessionId, index_snapshot_id: PIN.indexSnapshotId, token_budget: 1500 });

    const base = { agentsFiles: [{ path: 'AGENTS.md', content: '# Base' }] };
    const injectedRaw = applyEngineContextFilesOverride(ctx.contextFiles, false)(base);
    expect(injectedRaw.agentsFiles[1]).toMatchObject({ path: ENGINE_REPO_MAP_VIRTUAL_FILE, content: ctx.contextFiles[0].content });
    const injectedCompressed = applyEngineContextFilesOverride(ctx.contextFiles, true)(base);
    expect(injectedCompressed.agentsFiles[1].content).toBe(compressPrompt(ctx.contextFiles[0].content));
  });

  it('fails open (returns []) when backend is offline and preserves agentsFiles identity', async () => {
    const offlineFetch = vi.fn(async () => { throw new Error('ECONNREFUSED'); }) as unknown as typeof fetch;
    const files = await buildEngineContextFiles({ baseUrl: 'http://127.0.0.1:48721', fetchFn: offlineFetch }, PIN, 16000);
    expect(files).toEqual([]);
    const base = { agentsFiles: [{ path: 'AGENTS.md', content: '# Base' }] };
    expect(applyEngineContextFilesOverride(files, false)(base)).toBe(base);
  });

  it('resolveChatEngineSessionConfig prefers explicit config, falls back to port + global token, and fails open', async () => {
    const explicit: EngineSessionClientConfig = { baseUrl: 'https://engine.local', getAuthToken: () => 'tok-explicit' };
    expect(resolveChatEngineSessionConfig({ port: 9180 } as never, explicit)).toBe(explicit);
    expect(resolveChatEngineSessionConfig({ port: null } as never)).toBeUndefined();

    const prev = (globalThis as { __authTokenProvider?: () => string }).__authTokenProvider;
    (globalThis as { __authTokenProvider?: () => string }).__authTokenProvider = () => 'tok-live';
    try {
      const resolved = resolveChatEngineSessionConfig({ port: 48721 } as never);
      expect(resolved?.baseUrl).toBe('http://127.0.0.1:48721');
      expect(await resolved?.getAuthToken?.()).toBe('tok-live');
    } finally {
      (globalThis as { __authTokenProvider?: () => string }).__authTokenProvider = prev;
    }
  });
});
