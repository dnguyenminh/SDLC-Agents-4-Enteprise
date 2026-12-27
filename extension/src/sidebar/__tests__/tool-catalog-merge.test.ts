/**
 * Unit tests for tool-catalog-merge (SA4E-483).
 * Covers merge of local TOOLS + live backend catalog + Memento grants (incl. `tool:` prefix),
 * duplicate rows across workspace & global scopes, and `requireApproval: 'always'` override (SEC-483-03).
 */
import { describe, it, expect } from 'vitest';
import { isLocalGrantOverriddenByPolicy, mergeToolCatalog } from '../tool-catalog-merge';

describe('tool-catalog-merge', () => {
  const localTools = [
    { name: 'mem_search', description: 'Local search' },
    { name: 'code_search', description: 'Local code search' },
  ];
  const remoteTools = [
    {
      name: 'mem_search',
      description: 'Live search',
      serverId: 'code-intel',
      _policy: { visibility: 'visible' as const, outputMasking: 'pii-secrets' as const, requireApproval: 'always' as const },
    },
    {
      name: 'jira_get_issue',
      description: 'Get issue',
      serverId: 'atlassian',
      _policy: { visibility: 'hidden' as const, outputMasking: 'strict' as const, requireApproval: 'default' as const },
    },
  ];

  it('merges local TOOLS, live MCP tools, and Memento grants with raw keys preserved', () => {
    const rows = mergeToolCatalog(localTools, remoteTools, ['tool:mem_search', 'node -e'], []);
    const memRow = rows.find((r) => r.key === 'tool:mem_search');
    expect(memRow).toBeDefined();
    expect(memRow?.displayName).toBe('mem_search');
    expect(memRow?.kind).toBe('MCP Tool');
    expect(memRow?.saved).toBe(true);
    expect(memRow?.policy?.outputMasking).toBe('pii-secrets');
    // SEC-483-03: server `requireApproval: 'always'` overrides local Always Allow grant
    expect(memRow?.serverOverrideAlways).toBe(true);
    expect(memRow?.approvalStatus).toBe('Prompted (server override)');

    const sandboxRow = rows.find((r) => r.key === 'node -e');
    expect(sandboxRow?.kind).toBe('Sandbox');
    expect(sandboxRow?.approvalStatus).toBe('Always Allow (workspace)');

    const jiraRow = rows.find((r) => r.key === 'jira_get_issue');
    expect(jiraRow?.saved).toBe(false);
    expect(jiraRow?.policy?.visibility).toBe('hidden');
    expect(jiraRow?.approvalStatus).toBe('Ask (default)');
  });

  it('keeps separate rows when the same key exists in both workspace and global scopes', () => {
    const rows = mergeToolCatalog([], remoteTools, ['tool:mem_search'], ['tool:mem_search']);
    const matches = rows.filter((r) => r.key === 'tool:mem_search');
    expect(matches).toHaveLength(2);
    expect(matches.map((m) => m.scope)).toEqual(['workspace', 'global']);
  });

  it('shows full catalog as Ask (default) when zero saved grants exist', () => {
    const rows = mergeToolCatalog(localTools, remoteTools, [], []);
    expect(rows.length).toBe(3);
    expect(rows.every((r) => !r.saved && r.approvalStatus === 'Ask (default)')).toBe(true);
  });

  it('flags local grant override when policy mandates always (SEC-483-03)', () => {
    expect(isLocalGrantOverriddenByPolicy({ visibility: 'visible', outputMasking: 'none', requireApproval: 'always' })).toBe(true);
    expect(isLocalGrantOverriddenByPolicy({ visibility: 'visible', outputMasking: 'none', requireApproval: 'default' })).toBe(false);
    expect(isLocalGrantOverriddenByPolicy(undefined)).toBe(false);
  });

  it('marks dispatcher tools and formats parameter summaries with required markers', () => {
    const rows = mergeToolCatalog(
      [
        {
          name: 'execute_dynamic_tool',
          parameters: { type: 'object', properties: { tool_name: { type: 'string' }, arguments: { type: 'object' } }, required: ['tool_name'] },
        },
        {
          name: 'find_tools',
          parameters: { type: 'object', properties: { query: { type: 'string' }, top_k: { type: 'number' } }, required: ['query'] },
        },
      ],
      remoteTools,
      [],
      [],
    );
    const execRow = rows.find((r) => r.displayName === 'execute_dynamic_tool');
    expect(execRow?.isDispatcher).toBe(true);
    expect(execRow?.parametersSummary).toBe('tool_name*: string, arguments: object');
    const findRow = rows.find((r) => r.displayName === 'find_tools');
    expect(findRow?.isDispatcher).toBe(true);
    expect(findRow?.parametersSummary).toBe('query*: string, top_k: number');
    expect(rows[0].isDispatcher).toBe(true);
  });

  it('emits denied rows for workspace and global deny lists', () => {
    const rows = mergeToolCatalog(localTools, remoteTools, [], [], ['tool:mem_search'], ['node -e']);
    const deniedWs = rows.find((r) => r.key === 'tool:mem_search');
    expect(deniedWs?.decision).toBe('deny');
    expect(deniedWs?.approvalStatus).toBe('Denied (workspace)');
    expect(deniedWs?.serverOverrideAlways).toBe(false);
    const deniedGl = rows.find((r) => r.key === 'node -e');
    expect(deniedGl?.decision).toBe('deny');
    expect(deniedGl?.approvalStatus).toBe('Denied (global)');
  });

  it('preserves Built-in kind for local session-host tools (read, grep, etc.)', () => {
    const rows = mergeToolCatalog(
      [{ name: 'grep', kind: 'Built-in', description: 'Search text' }],
      [],
      [],
      [],
      ['tool:grep'],
    );
    const row = rows.find((r) => r.displayName === 'grep');
    expect(row?.kind).toBe('Built-in');
    expect(row?.approvalStatus).toBe('Denied (workspace)');
  });
});
