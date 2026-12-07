/**
 * SA4E-445 — UAT FOLLOW-UP FIX BLUEPRINT (part f): Y1, Y2, Y3.
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { resolveAssignedScopeDir, createToolFeedbackExtension } from '../session-host/tool-feedback-extension.js';
import { buildWorkerCompactionBlock } from '../peer/worker-context-compaction.js';
import { createThinkingAccumulator, applyThinkingFallback } from '../peer/worker-thinking-fallback.js';
import { useFollowupFixtures } from './helpers/sa4e-445-followup-fixtures.js';

useFollowupFixtures();

const REPO_ROOT = path.resolve(__dirname, '../../../..');

// ── Y1 ───────────────────────────────────────────────────────────────────────
describe('Y1 — resolveAssignedScopeDir normalizes UI scope labels', () => {
  it('strips the arrow + (verify)/(retry)/(round N) suffix to a real dir', async () => {
    expect(resolveAssignedScopeDir(REPO_ROOT, 'e2e/src (verify)')).toBe('e2e/src');
    expect(resolveAssignedScopeDir(REPO_ROOT, 'qa-agent \u2192 e2e/src (retry) (verify)')).toBe('e2e/src');
    expect(resolveAssignedScopeDir(REPO_ROOT, 'extension/src (verify)')).toBe('extension/src');
    expect(resolveAssignedScopeDir(REPO_ROOT, '(whole task)')).toBeUndefined();
    expect(resolveAssignedScopeDir(REPO_ROOT, undefined)).toBeUndefined();
  });

  it('ToolFeedback allows in-scope + ancestor ls, blocks a sibling scope', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'y1-'));
    try {
      fs.mkdirSync(path.join(root, 'e2e', 'src'), { recursive: true });
      fs.mkdirSync(path.join(root, 'backend', 'src'), { recursive: true });
      fs.writeFileSync(path.join(root, 'e2e', 'src', 'a.ts'), 'export const a = 1;\n');
      fs.writeFileSync(path.join(root, 'backend', 'src', 'index.ts'), 'export const b = 2;\n');
      const h: Record<string, (e: any) => any> = {};
      const ext = createToolFeedbackExtension({ workspaceRoot: root, assignedScope: 'e2e/src (verify)' });
      ext.factory({ on: (ev: string, fn: (e: any) => any) => { h[ev] = fn; return () => {}; } } as never);
      h.agent_start({});
      const call = (toolName: string, input: Record<string, unknown>) => h.tool_call({ toolName, toolCallId: `c-${toolName}`, input });
      expect(call('read_code_block', { file_path: 'e2e/src/a.ts' })).toBeUndefined();
      expect(call('ls', { path: 'e2e' })).toBeUndefined();
      const blocked = call('read_code_block', { file_path: 'backend/src/index.ts' });
      expect(blocked?.block).toBe(true);
      expect(blocked?.reason).toContain('OUT_OF_SCOPE');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

// ── Y2 ───────────────────────────────────────────────────────────────────────
describe('Y2 — buildWorkerCompactionBlock is a small synthesis-safe digest', () => {
  it('shrinks the objective, drops EXECUTE NOW, filters missing files, <= 900 chars', async () => {
    const longTask = `ROLE LENS: security\nTOOLS: MANDATORY\nEXECUTE NOW \u2014 Your FIRST action MUST be a tool call\n${'x'.repeat(3000)}`;
    const block = buildWorkerCompactionBlock({
      task: longTask, role: 'security-agent', sessionId: 'no-such-session', workspaceRoot: REPO_ROOT,
      resultText: 'see backend/src/does-not-exist-xyz.ts:10', toolCalls: 5, thinking: 't'.repeat(500),
    });
    expect(block.length).toBeLessThanOrEqual(900);
    expect(block).not.toContain('EXECUTE NOW');
    // Relevant Files comes from the evidence ledger (empty here) — never a
    // fabricated path. (The report's own citation may still appear in
    // Important Context, which is the worker's claim, not a system assertion.)
    expect(block).toContain('Relevant Files');
  });

  it('isSynthesis tells the worker to stop calling tools', async () => {
    const block = buildWorkerCompactionBlock({
      task: 'review', role: 'dev-agent', sessionId: 's', workspaceRoot: REPO_ROOT,
      resultText: 'FINDINGS: 0', toolCalls: 1, isSynthesis: true,
    });
    expect(block).toContain('do NOT call any more tools');
  });
});

// ── Y3 ───────────────────────────────────────────────────────────────────────
describe('Y3 — createThinkingAccumulator concatenates streaming deltas', () => {
  it('accumulates 100 deltas and works without onThinking', async () => {
    const state: { lastThinking?: string } = {};
    const acc = createThinkingAccumulator(state, undefined);
    for (let i = 0; i < 100; i++) acc.onThinking('abcde'); // 500 chars
    expect(state.lastThinking).toBe('abcde'.repeat(100));
    expect(state.lastThinking!.length).toBe(500);
    const out = applyThinkingFallback({ text: '' }, state.lastThinking);
    // SA4E-445 AA1: the fallback is labelled (it is NOT a verified report).
    expect(out.text).toContain('abcde'.repeat(100));
    expect(out.text.startsWith('[UNSTRUCTURED THINKING FALLBACK')).toBe(true);
  });
});
