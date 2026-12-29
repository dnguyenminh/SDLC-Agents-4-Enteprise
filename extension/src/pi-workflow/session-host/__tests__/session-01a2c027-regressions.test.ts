/**
 * Regression suite covering the exact 5 root causes captured in session 01a2c027:
 *  1. `find_tools` read-intent + `ticket`→`issue` synonym ranks `jira_get_issue` #1.
 *  2. `peer` domain allowlist keeps `mem_search`, `grep`, and `find`.
 *  3. `bridgeErrorResult` classifies `FORBIDDEN / RBAC_*` as non-retryable RBAC denial.
 *  4. `ToolActivityDigest` does not harvest `.md` / `.json` `read` calls as test failures.
 */
import { describe, expect, it } from 'vitest';
import {
  registerLocalDiscoverableTool,
  searchLocalDiscoverableTools,
} from '../../../pi-agent/extensions/local-discovery-tools.js';
import { bridgeErrorResult } from '../../../pi-agent/extensions/bridge-denials.js';
import { deriveAllowlistForDomain } from '../tool-domain-registry.js';
import { ToolActivityDigest } from '../turn-tool-digest.js';
import { getOrCreateEvidenceStore } from '../session-evidence-store.js';

describe('session 01a2c027 regressions', () => {
  it('ranks jira_get_issue #1 for read-intent Jira ticket queries', () => {
    const dummy = { inputSchema: { type: 'object', properties: {} }, execute: async () => ({}) };
    for (const [name, desc] of [
      ['jira_add_comment', 'Add a comment to a Jira issue'],
      ['jira_add_watcher', 'Add a watcher to a Jira issue'],
      ['jira_add_worklog', 'Add a worklog to a Jira issue'],
      ['jira_attach_file', 'Attach a file to a Jira issue'],
      ['jira_get_project', 'Get project details by key'],
      ['jira_get_issue', 'Get full details of a Jira issue by key'],
    ] as const) {
      registerLocalDiscoverableTool({ name, description: desc, ...dummy });
    }
    const results = searchLocalDiscoverableTools('read Jira ticket SA4E-485 details and status', 5);
    expect(results[0]?.name).toBe('jira_get_issue');
  });

  it('keeps mem_search, grep, and find in the peer domain allowlist', () => {
    const allowed = deriveAllowlistForDomain(
      ['peer_spawn_tab', 'peer_list', 'mem_search', 'grep', 'find', 'ls', 'read', 'write', 'sandbox_exec', 'find_tools', 'execute_dynamic_tool'],
      'peer',
    );
    expect(allowed).toEqual(expect.arrayContaining([
      'peer_spawn_tab', 'peer_list', 'mem_search', 'grep', 'find', 'ls', 'read', 'find_tools', 'execute_dynamic_tool',
    ]));
    expect(allowed).not.toContain('sandbox_exec');
  });

  it('formats RBAC_NO_MCP_ACCESS as a non-retryable denial pointing to Admin RBAC', () => {
    const res = bridgeErrorResult(
      'execute_dynamic_tool',
      "FORBIDDEN: Access denied for tool 'code_search' (RBAC_NO_MCP_ACCESS)",
    );
    expect(res.isError).toBe(true);
    const text = res.content[0]?.text ?? '';
    expect(text).toContain('do NOT retry');
    expect(text).toContain('MCP_ACCESS');
    expect(text).toContain('Admin Portal');
  });

  it('does not harvest plain .md or .json reads as test_failure evidence', () => {
    const sessionId = `reg-01a2c027-${Date.now()}`;
    const digest = new ToolActivityDigest(sessionId, undefined);
    digest.observeStart({ toolName: 'read', toolCallId: 'c1', args: { path: '.code-intel/skills/sm-autonomy-L3.md' } });
    digest.observeEnd({
      toolName: 'read',
      toolCallId: 'c1',
      isError: false,
      result: { content: [{ type: 'text', text: 'FAIL: circuit breaker open after 3 failures' }] },
    });
    digest.observeStart({ toolName: 'read', toolCallId: 'c2', args: { path: 'STATUS.json' } });
    digest.observeEnd({
      toolName: 'read',
      toolCallId: 'c2',
      isError: false,
      result: { content: [{ type: 'text', text: '{"ticket":"SA4E-449","status":"failed"}' }] },
    });
    expect(getOrCreateEvidenceStore(sessionId).getEvidence()).toHaveLength(0);
  });
});
