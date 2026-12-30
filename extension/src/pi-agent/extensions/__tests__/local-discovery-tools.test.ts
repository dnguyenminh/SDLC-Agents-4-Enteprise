/**
 * Verifies ranked local tool discovery, top-k capping, and fail-closed RBAC
 * summary behavior inside `buildFindToolsDescription()` / `buildMcpBridgeAgentTools()`.
 */
import { describe, expect, it } from 'vitest';
import {
  buildFindToolsDescription,
  mergeLocalToolsIntoFindResult,
  registerLocalDiscoverableTool,
  searchLocalDiscoverableTools,
  summarizeToolCatalog,
} from '../local-discovery-tools';
import { buildMcpBridgeAgentTools } from '../mcp-bridge-extension';
import { registerLocalTool } from '../../../backend-local-tools';
import type { McpBridge } from '../../../mcp/mcp-bridge';

describe('local-discovery-tools — ranking, limits, and RBAC summary', () => {
  registerLocalDiscoverableTool({
    name: 'alpha_list_items',
    description: 'List alpha items from local store',
    inputSchema: { type: 'object', properties: {} },
    execute: async () => ({}),
  });
  registerLocalDiscoverableTool({
    name: 'beta_search_files',
    description: 'Search files and list entries',
    inputSchema: { type: 'object', properties: {} },
    execute: async () => ({}),
  });
  registerLocalDiscoverableTool({
    name: 'gamma_unrelated',
    description: 'Completely unrelated helper',
    inputSchema: { type: 'object', properties: {} },
    execute: async () => ({}),
  });

  it('ranks name matches ahead of description matches and filters weak single-word description noise', () => {
    const res = searchLocalDiscoverableTools('alpha list', 5);
    expect(res.map((t) => t.name)).toEqual(['alpha_list_items']);
  });

  it('enforces limit when merging local tools into find_tools results', () => {
    const merged = mergeLocalToolsIntoFindResult('list files', {
      tools: [{ name: 'b1' }, { name: 'b2' }, { name: 'b3' }],
    }, 3) as { tools: Array<{ name: string }> };
    expect(merged.tools).toHaveLength(3);
  });

  it('summarizes prefix groups dynamically without meta-tools', () => {
    expect(summarizeToolCatalog(['jira_get_issue', 'jira_search', 'mem_search', 'find_tools', 'execute_dynamic_tool']))
      .toBe('jira (2), mem');
  });

  it('buildFindToolsDescription omits backend groups when remoteToolNames is empty (RBAC fail-closed)', () => {
    const desc = buildFindToolsDescription('Base desc.', []);
    expect(desc).not.toContain('Backend tool groups:');
  });

  it('buildMcpBridgeAgentTools never leaks static TOOLS into find_tools when remoteToolNames is []', () => {
    const fakeBridge = { callTool: async () => '' } as unknown as McpBridge;
    const tools = buildMcpBridgeAgentTools(fakeBridge, { allowDynamicChaining: true, remoteToolNames: [] });
    const findTools = tools.find((t) => t.name === 'find_tools');
    expect(findTools?.description).not.toContain('Backend tool groups:');
    expect(findTools?.description).not.toContain('jira');
  });

  it('finds extension backend-local-tools (e.g. jira_get_issue) via searchLocalDiscoverableTools', () => {
    registerLocalTool(
      'jira_get_issue',
      async () => ({ content: [{ type: 'text', text: '{}' }] }),
      {
        name: 'jira_get_issue',
        description: 'Get a Jira issue by key',
        inputSchema: { type: 'object', properties: { issue_key: { type: 'string' } }, required: ['issue_key'] },
      },
    );
    const res = searchLocalDiscoverableTools('jira', 5);
    expect(res.map((t) => t.name)).toContain('jira_get_issue');
    expect(res.find((t) => t.name === 'jira_get_issue')?.inputSchema).toMatchObject({ required: ['issue_key'] });
  });

  it('merges extension local tools into real MCP { content: [{ type: text, text }] } envelope', () => {
    const mcpEnvelope = JSON.stringify({
      content: [{
        type: 'text',
        text: JSON.stringify({ tools: [{ name: 'find_hot_paths', score: 0.46 }], query: 'jira ticket' }),
      }],
    });
    const out = mergeLocalToolsIntoFindResult('find directory for SA4E-486 jira ticket document', mcpEnvelope, 5) as string;
    const parsed = JSON.parse(out) as { content: Array<{ text: string }> };
    const inner = JSON.parse(parsed.content[0].text) as { tools: Array<{ name: string; source?: string }> };
    expect(inner.tools[0].name).toBe('jira_get_issue');
    expect(inner.tools[0].source).toBe('extension-local');
    expect(inner.tools.length).toBeLessThanOrEqual(5);
  });

  it('promotes matching local tool even when WrapperServer already appended it at the tail', () => {
    const mcpEnvelope = JSON.stringify({
      content: [{
        type: 'text',
        text: JSON.stringify({
          tools: [
            { name: 'code_file_meta', score: 0.32 },
            { name: 'mem_ingest_file', score: 0.27 },
            { name: 'get_file_skeleton', score: 0.26 },
            { name: 'get_module_context', score: 0.26 },
            { name: 'agentshield_scan', score: 0.18 },
            { name: 'jira_get_issue', description: 'Get a Jira issue by key' },
          ],
          query: 'read Jira ticket file SA4E-486 contents',
        }),
      }],
    });
    const out = mergeLocalToolsIntoFindResult('read Jira ticket file SA4E-486 contents', mcpEnvelope, 5) as string;
    const inner = JSON.parse(JSON.parse(out).content[0].text) as { tools: Array<{ name: string; source?: string }> };
    expect(inner.tools[0].name).toBe('jira_get_issue');
    expect(inner.tools[0].source).toBe('extension-local');
    expect(inner.tools).toHaveLength(5);
  });

  it('does not crowd out backend results with generic list/read/directory/markdown stopwords', () => {
    registerLocalDiscoverableTool({
      name: 'design_gate_list_rules',
      description: 'List design quality rules',
      inputSchema: { type: 'object', properties: {} },
      execute: async () => ({}),
    });
    registerLocalDiscoverableTool({
      name: 'ide_list_sessions',
      description: 'List active IDE sessions',
      inputSchema: { type: 'object', properties: {} },
      execute: async () => ({}),
    });
    const locals = searchLocalDiscoverableTools('list files in directory and read markdown document', 5);
    expect(locals.map((t) => t.name)).not.toContain('design_gate_list_rules');
    expect(locals.map((t) => t.name)).not.toContain('ide_list_sessions');
    expect(locals.map((t) => t.name)).not.toContain('alpha_list_items');

    const backendTools = [{ name: 'backend_doc_reader', score: 0.61 }, { name: 'backend_dir_lister', score: 0.55 }];
    const merged = mergeLocalToolsIntoFindResult('list files in directory and read markdown document', {
      tools: backendTools,
    }, 5) as { tools: Array<{ name: string }> };
    expect(merged.tools.map((t) => t.name)).toEqual(['backend_doc_reader', 'backend_dir_lister']);
  });

  it('returns jira_get_issue first for "read Jira ticket file and check document status"', () => {
    const res = searchLocalDiscoverableTools('read Jira ticket file and check document status', 5);
    expect(res[0]?.name).toBe('jira_get_issue');
  });

  it('keeps hidden:true backend-local-tools (e.g. jira_*, pega_*) discoverable via find_tools while hidden from top-level TOOLS', () => {
    registerLocalTool(
      'jira_get_sprints_hidden_test',
      async () => ({ content: [{ type: 'text', text: '{}' }] }),
      {
        name: 'jira_get_sprints_hidden_test',
        description: 'Get sprints for a board',
        inputSchema: { type: 'object', properties: {} },
        hidden: true,
      },
    );
    expect(searchLocalDiscoverableTools('jira', 10).map((t) => t.name)).toContain('jira_get_sprints_hidden_test');
  });

  it('ranks jira_get_issue #1 ahead of jira_add_comment/jira_get_project on "get" queries', () => {
    registerLocalTool('jira_add_comment', async () => ({}), {
      name: 'jira_add_comment',
      description: 'Add a comment to a Jira issue',
      inputSchema: { type: 'object', properties: {} },
      hidden: true,
    });
    registerLocalTool('jira_get_project', async () => ({}), {
      name: 'jira_get_project',
      description: 'Get project details by key',
      inputSchema: { type: 'object', properties: {} },
      hidden: true,
    });
    const res1 = searchLocalDiscoverableTools('read Jira ticket SA4E-486 get ticket details', 5);
    expect(res1.map((t) => t.name)).toContain('jira_get_issue');
    const res2 = searchLocalDiscoverableTools('get Jira issue fields summary description', 5);
    expect(res2[0]?.name).toBe('jira_get_issue');
  });
});
