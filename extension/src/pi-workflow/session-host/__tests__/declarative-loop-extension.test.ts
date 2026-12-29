/**
 * SA4E-488 — End-to-end tests for the declarative Goal/Check/Adjust/Stop loop:
 *  - frontmatter preservation through `parseAgentFrontmatter` & `parsePersonaFromContent`
 *  - runtime `createDeclarativeLoopExtension` firing Adjust follow-ups until
 *    real checks pass (or maxAdjustRetries stops the loop cleanly).
 */
import { describe, expect, it, vi } from 'vitest';
import { parseAgentFrontmatter } from '../../../chat-panel/ChatStateManager/fs-helpers.js';
import { parsePersonaFromContent } from '../../peer/agent-persona.js';
import {
  DECLARATIVE_LOOP_ADJUST_TYPE,
  createDeclarativeLoopExtension,
  isEmptyEvidenceResult,
} from '../declarative-loop-extension.js';

const AGENT_MD = `---
name: e2e-verifier
tools: ["read", "shell", "@mcp"]
delegation: false
accessMode: read-only
doneCriteria: ["ticket read", "typecheck clean"]
checks: ["jira_get_issue", "npx tsc --noEmit"]
stopRules: ["all checks pass", "max 3 adjust retries"]
maxLoopAdjustRetries: 3
---

# E2E Verifier
Checks real tool output before finishing.
`;

function mountLoop(requiredChecks: string[], maxAdjustRetries = 2) {
  const handlers = new Map<string, (ev: unknown) => unknown>();
  const sent: Array<{ msg: { customType: string; content: string; display: boolean }; opts: unknown }> = [];
  const api = {
    on: (name: string, fn: (ev: unknown) => unknown) => { handlers.set(name, fn); },
    sendMessage: vi.fn((msg: { customType: string; content: string; display: boolean }, opts: unknown) => {
      sent.push({ msg, opts });
    }),
  };
  const ext = createDeclarativeLoopExtension({ requiredChecks, maxAdjustRetries });
  ext.factory(api as never);
  return {
    toolResult: (ev: Record<string, unknown>) => handlers.get('tool_result')?.(ev),
    agentEnd: () => handlers.get('agent_end')?.({}),
    sent,
  };
}

describe('SA4E-488 — real end-to-end declarative loop', () => {
  it('preserves declarative metadata in both ChatStateManager and peer agent-persona loaders', () => {
    const info = parseAgentFrontmatter(AGENT_MD, 'e2e-verifier');
    expect(info.declaredTools).toEqual(['read', 'shell', '@mcp']);
    expect(info.delegation).toBe(false);
    expect(info.accessMode).toBe('read-only');
    expect(info.doneCriteria).toEqual(['ticket read', 'typecheck clean']);
    expect(info.checks).toEqual(['jira_get_issue', 'npx tsc --noEmit']);
    expect(info.stopRules).toEqual(['all checks pass', 'max 3 adjust retries']);
    expect(info.maxLoopAdjustRetries).toBe(3);
    expect(info.personaBody).not.toContain('---');

    const peer = parsePersonaFromContent('e2e-verifier', AGENT_MD);
    expect(peer.declaredTools).toEqual(['read', 'shell', '@mcp']);
    expect(peer.delegation).toBe(false);
    expect(peer.checks).toEqual(['jira_get_issue', 'npx tsc --noEmit']);
    expect(peer.doneCriteria).toEqual(['ticket read', 'typecheck clean']);
    expect(peer.stopRules).toEqual(['all checks pass', 'max 3 adjust retries']);
    expect(peer.maxLoopAdjustRetries).toBe(3);
  });

  it('triggers Adjust follow-up on missing checks, ignores failed checks, and stops when all pass', () => {
    const loop = mountLoop(['jira_get_issue', 'npx tsc --noEmit'], 2);

    // 1. Failing sandbox_exec must NOT satisfy the check
    loop.toolResult({
      toolName: 'sandbox_exec',
      input: { executable: 'npx', args: ['tsc', '--noEmit'] },
      content: [{ type: 'text', text: 'exitCode=1\nTS2322 error' }],
      isError: false,
    });
    loop.agentEnd();
    expect(loop.sent).toHaveLength(1);
    expect(loop.sent[0].msg.customType).toBe(DECLARATIVE_LOOP_ADJUST_TYPE);
    expect(loop.sent[0].msg.content).toContain('Adjust 1/2');
    expect(loop.sent[0].msg.content).toContain('jira_get_issue');
    expect(loop.sent[0].msg.content).toContain('npx tsc --noEmit');

    // 2. Passing execute_dynamic_tool(jira_get_issue) + sandbox_exec(exitCode=0) satisfies all checks
    loop.toolResult({
      toolName: 'execute_dynamic_tool',
      input: { toolName: 'jira_get_issue', arguments: { issue_key: 'SA4E-488' } },
      content: [{ type: 'text', text: '{"key":"SA4E-488"}' }],
      isError: false,
    });
    loop.toolResult({
      toolName: 'sandbox_exec',
      input: { executable: 'npx', args: ['tsc', '--noEmit'] },
      content: [{ type: 'text', text: 'exitCode=0\ncwd=extension' }],
      isError: false,
    });
    loop.agentEnd();
    expect(loop.sent).toHaveLength(1); // no second follow-up — all checks verified
  });

  it('enforces maxAdjustRetries stop rule and resets cleanly for the next user turn', () => {
    const loop = mountLoop(['tsc --noEmit'], 2);
    // Turn 1: exhaust retry budget -> stops cleanly after 2 Adjust follow-ups
    loop.agentEnd();
    loop.agentEnd();
    loop.agentEnd(); // exceeds maxAdjustRetries=2 -> resets state for next user turn
    expect(loop.sent).toHaveLength(2);
    expect(loop.sent[0].msg.content).toContain('Adjust 1/2');
    expect(loop.sent[1].msg.content).toContain('Adjust 2/2');

    // Turn 2: fresh state — missing check triggers Adjust 1/2 again (not permanently dead)
    loop.agentEnd();
    expect(loop.sent).toHaveLength(3);
    expect(loop.sent[2].msg.content).toContain('Adjust 1/2');

    // Runner-prefix normalization: `npx tsc --noEmit` satisfies `tsc --noEmit`
    loop.toolResult({
      toolName: 'sandbox_exec',
      input: { executable: 'npx', args: ['tsc', '--noEmit'] },
      content: [{ type: 'text', text: 'exitCode=0' }],
      isError: false,
    });
    loop.agentEnd(); // done -> clears passed for Turn 3
    expect(loop.sent).toHaveLength(3);

    // Turn 3: stale pass from Turn 2 must NOT carry over
    loop.agentEnd();
    expect(loop.sent).toHaveLength(4);
    expect(loop.sent[3].msg.content).toContain('Adjust 1/2');
  });

  it('emits elapsed time and distinct evidence source count telemetry on Adjust and completion', () => {
    const telemetry: Array<{ retry: number; sources: number; done: boolean; elapsedMs: number; missing: readonly string[] }> = [];
    const statuses: Array<{ working: boolean; label: string }> = [];
    const handlers = new Map<string, (ev: unknown) => unknown>();
    const api = {
      on: (name: string, fn: (ev: unknown) => unknown) => { handlers.set(name, fn); },
      sendMessage: vi.fn(),
    };
    createDeclarativeLoopExtension({
      requiredChecks: ['jira_get_issue', 'mem_search'],
      maxAdjustRetries: 2,
      onLoopTelemetry: (ev) => telemetry.push(ev),
      onWorkingStatus: (working, label) => statuses.push({ working, label }),
    }).factory(api as never);

    handlers.get('tool_result')?.({
      toolName: 'execute_dynamic_tool',
      input: { toolName: 'jira_get_issue' },
      content: [{ type: 'text', text: '{"key":"SA4E-488"}' }],
      isError: false,
    });
    handlers.get('agent_end')?.({});
    expect(telemetry[0]).toMatchObject({ retry: 1, sources: 1, done: false, missing: ['mem_search'] });
    expect(telemetry[0].elapsedMs).toBeGreaterThanOrEqual(0);
    expect(statuses[0].working).toBe(true);
    expect(statuses[0].label).toContain('Loop Adjust 1/2');
    expect(statuses[0].label).toContain('1 source(s)');

    handlers.get('tool_result')?.({
      toolName: 'mem_search',
      input: { query: 'SA4E-488' },
      content: [{ type: 'text', text: 'found' }],
      isError: false,
    });
    handlers.get('agent_end')?.({});
    expect(telemetry[1]).toMatchObject({ retry: 1, sources: 2, done: true, missing: [] });
    expect(statuses[1].working).toBe(false);
    expect(statuses[1].label).toContain('Loop verified');
    expect(statuses[1].label).toContain('2 source(s)');
  });

  it('prevents CRAG Adjust amplification on empty retrieval, tracks elapsedMs from before_agent_start, and narrows source IDs', async () => {
    expect(isEmptyEvidenceResult('mem_search', '{"results":[{"entry_id":"e1"}],"matches":[]}')).toBe(false);
    expect(isEmptyEvidenceResult('mem_search', '{"results":[],"matches":[]}')).toBe(true);
    expect(isEmptyEvidenceResult('mem_search', 'Không đủ dữ liệu để trả lời')).toBe(true);

    const telemetry: Array<{ retry: number; sources: number; done: boolean; elapsedMs: number; missing: readonly string[] }> = [];
    const handlers = new Map<string, (ev: unknown) => unknown>();
    const api = {
      on: (name: string, fn: (ev: unknown) => unknown) => { handlers.set(name, fn); },
      sendMessage: vi.fn(),
    };
    createDeclarativeLoopExtension({
      requiredChecks: ['mem_search'],
      maxAdjustRetries: 2,
      onLoopTelemetry: (ev) => telemetry.push(ev),
    }).factory(api as never);

    handlers.get('before_agent_start')?.({});
    await new Promise((r) => setTimeout(r, 15));

    // Empty / out-of-scope retrieval satisfies check (no Adjust loop) but adds 0 evidence sources
    handlers.get('tool_result')?.({
      toolName: 'mem_search',
      input: { query: 'missing' },
      content: [{ type: 'text', text: '{"results":[]}' }],
      isError: false,
    });
    handlers.get('agent_end')?.({});
    expect(telemetry[0]).toMatchObject({ retry: 0, sources: 0, done: true, missing: [] });
    expect(telemetry[0].elapsedMs).toBeGreaterThanOrEqual(10);

    // Non-empty retrieval counts only path + entry_id (ignores generic id/key metadata)
    handlers.get('tool_result')?.({
      toolName: 'mem_search',
      input: { query: 'SA4E-488' },
      content: [{ type: 'text', text: '{"results":[{"path":"src/a.ts","entry_id":"e1","id":"meta1","key":"k1"}]}' }],
      isError: false,
    });
    handlers.get('agent_end')?.({});
    expect(telemetry[1]).toMatchObject({ retry: 0, sources: 2, done: true, missing: [] });
  });
});
