/**
 * SA4E-85 — E2E-UI + SIT scenarios (logic-level).
 * Converted from manual test.todo placeholders to automated tests.
 * Each test validates the underlying logic that the browser/webview layer
 * renders. Full DOM rendering remains covered by webview integration tests.
 * (SIT block split into ui-scenarios.sit.test.ts — ≤200 lines/file rule.)
 */

import { describe, test, expect, vi } from 'vitest';
import { StreamHandler } from '../../mcp/stream-handler';
import { ContextUsageTracker } from '../../chat-panel/context-usage-tracker';
import { requiresApproval, getDangerousTools, getSafeTools } from '../../chat/engine/ToolApprovalClassifier';
import { computeUnifiedDiff, countDiffLines } from '../../chat/diff/diff-utils';
import { validateAgentRole, buildResourceLoaderOptions, AGENT_PROMPTS, ALLOWED_ROLES } from '../../pi-agent/agent-configurator';

describe('E2E-UI: Chat Panel Interaction (Logic)', () => {
  // STC Reference: E2E-UI-01 — User sends message and sees streamed response
  test('streamed response: StreamHandler emits buffered tokens then complete', () => {
    const emitted: Array<{ type: string; eventType?: string; content?: string }> = [];
    const emit = vi.fn((msg: any) => { emitted.push(msg); });

    const handler = new StreamHandler(emit);
    const streamId = 'test-stream-1';

    handler.emitToken('chat', 'Hello', streamId);
    handler.emitToken('chat', ' World', streamId);
    // Tokens are debounced (50ms) — nothing flushed yet
    expect(emitted.filter(e => e.type === 'chat:streamChunk')).toHaveLength(0);

    // emitComplete flushes pending tokens first, then the complete event
    handler.emitComplete('chat', 100, streamId);

    const chunks = emitted.filter(e => e.type === 'chat:streamChunk');
    expect(chunks).toHaveLength(2);
    expect(chunks[0].content).toBe('Hello');
    expect(chunks[1].content).toBe(' World');
    expect(emitted.some(e => e.type === 'chat:streamComplete')).toBe(true);
    handler.dispose();
  });

  // STC Reference: E2E-UI-02 — Permission guard appears for dangerous tool
  test('permission guard: write/exec tools require approval, read tools do not', () => {
    for (const dangerous of ['write_file', 'delete_file', 'execute_shell', 'stream_write_file']) {
      expect(requiresApproval(dangerous)).toBe(true);
    }
    for (const safe of ['read_file', 'list_directory', 'search_text', 'get_diagnostics', 'get_open_files']) {
      expect(requiresApproval(safe)).toBe(false);
    }
    expect(getDangerousTools().size).toBeGreaterThan(0);
    expect(getSafeTools().size).toBeGreaterThan(0);
  });

  // STC Reference: E2E-UI-03 — Context badge shows token usage
  test('context badge: tracker computes token percentage with threshold state', () => {
    const tracker = new ContextUsageTracker(100000);
    tracker.updateFromMessages('tab1', [{ content: 'x'.repeat(100000) }]); // ~25k tokens
    tracker.addToolTokens('tab1', 'tool output '.repeat(50)); // ~150 tokens

    const payload = tracker.getUsagePayload('tab1');
    expect(payload.maxTokens).toBe(100000);
    expect(payload.total.tokens).toBeGreaterThan(25000);
    expect(payload.total.percentage).toBeGreaterThanOrEqual(25);
    expect(payload.total.percentage).toBeLessThanOrEqual(100);
    expect(['safe', 'warning', 'critical', 'full']).toContain(payload.total.threshold);
  });

  // STC Reference: E2E-UI-04 — Agent selector switches agent
  test('agent selector: role validation + prompt switching per agent', () => {
    expect(() => validateAgentRole('DEV')).not.toThrow();
    expect(() => validateAgentRole('NOT_A_ROLE')).toThrow(/Invalid agentRole/);

    const replace = buildResourceLoaderOptions({ cwd: '/ws', agentDir: '/agent' }, 'DEV', 'replace');
    expect(replace.systemPromptOverride).toBe(AGENT_PROMPTS.DEV);
    expect(replace.appendSystemPromptOverride).toEqual([]);

    const append = buildResourceLoaderOptions({ cwd: '/ws', agentDir: '/agent' }, 'QA', 'append');
    expect(append.systemPromptOverride).toBeUndefined();
    expect(append.appendSystemPromptOverride).toEqual([AGENT_PROMPTS.QA]);

    // Every allowed role maps to a distinct non-empty prompt
    expect(ALLOWED_ROLES.length).toBe(Object.keys(AGENT_PROMPTS).length);
    for (const role of ALLOWED_ROLES) {
      expect(AGENT_PROMPTS[role].length).toBeGreaterThan(0);
    }
  });

  // STC Reference: E2E-UI-05 — Diff block accept/reject buttons work
  test('diff block: unified diff computes added/removed line counts', () => {
    const original = 'line 1\nline 2\nline 3';
    const modified = 'line 1\nline 2 modified\nline 3\nline 4';

    const diff = computeUnifiedDiff('test.txt', original, modified);
    const { linesAdded, linesRemoved } = countDiffLines(diff);

    expect(linesAdded).toBe(3); // "+line 2 modified", "+line 3", "+line 4"
    expect(linesRemoved).toBe(2); // "-line 2", "-line 3" (no-newline-at-EOF re-adds line 3)
    expect(diff).toContain('-line 2');
    expect(diff).toContain('+line 2 modified');
    expect(diff).toContain('+line 4');

    // Identical content produces an empty change set (accept = no-op)
    const noDiff = countDiffLines(computeUnifiedDiff('t.txt', 'same', 'same'));
    expect(noDiff.linesAdded).toBe(0);
    expect(noDiff.linesRemoved).toBe(0);
  });
});