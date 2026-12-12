/**
 * SA4E-445 — the UNIFIED FIX BLUEPRINT (2026-11-28), PHẦN A: A5..A9.
 *
 * (Split out of `sa4e-445-blueprint-part-a.test.ts` — the repo standard keeps
 * every file inside 200 lines; every assertion below is VERBATIM.)
 *
 *  A5 — a `read_code_block` FILE_NOT_FOUND counts as a failure.
 *  A6 — the agent run exposes the task id and the files it really read.
 *  A7 — grep / find never expose the `.pi` or `.code-intel` metadata trees.
 *  A8 — the persona fallback keeps every section and is cached.
 *  A9 — the thinking digest never lands in the visible assistant text.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createRepetitiveToolCallGuard } from '../session-host/repetitive-tool-call-guard.js';
import { FAILURE_LOOP_EXEMPT_TOOLS, isToolFailureResult } from '../session-host/repetitive-tool-call-detector.js';
import { EnoentFeedback } from '../session-host/tool-feedback-enoent.js';
import { resolveTaskId } from '../peer/peer-task-id.js';
import { toAgentStateRow } from '../peer/agent-state-tool.js';
import { getAgentRuns, resetAgentRuns } from '../peer/agent-runs.js';
import {
  EMPTY_INTERNAL_FILTERED_TEXT, filterInternalLines, isInternalFindLine, isInternalGrepLine, isInternalPath,
} from '../pi-coding-tools-internal.js';
import { compressPersona } from '../session-host/persona-compressor.js';
import { compressSectionsDeterministically } from '../session-host/persona-compressor-sections.js';
import { PeerRegistry } from '../peer/registry.js';
import { compactHistoricalThinkingToTempKb } from '../transcript-compaction/thinking-compactor.js';

describe('SA4E-445 A5 — a read_code_block FILE_NOT_FOUND counts as a failure', () => {
  it('detects the MCP-style error payload as a failure', () => {
    const payload = { content: [{ type: 'text', text: '{"status":"error","code":"FILE_NOT_FOUND","message":"ENOENT"}' }] };
    expect(isToolFailureResult(payload)).toBe(true);
  });

  it('does NOT exempt read_code_block from the failure-loop counter', () => {
    expect(FAILURE_LOOP_EXEMPT_TOOLS.has('read_code_block')).toBe(false);
  });

  it('trips the circuit breaker after 3 identical failing read_code_block calls', () => {
    const guard = createRepetitiveToolCallGuard({ abort: vi.fn(async () => {}) }, { onToolEvent: vi.fn() } as never);
    for (let i = 0; i < 3; i++) {
      guard.observe({ type: 'tool_execution_start', toolCallId: `c${i}`, toolName: 'read_code_block', args: { file_path: '/w/missing.ts' } });
      guard.observe({
        type: 'tool_execution_end', toolCallId: `c${i}`, toolName: 'read_code_block', isError: false,
        result: { content: [{ type: 'text', text: '{"status":"error","code":"FILE_NOT_FOUND","message":"ENOENT"}' }] },
      });
    }
    expect(guard.isTripped()).toBe(true);
  });

  it('records the miss of read_code_block even without the isError flag', () => {
    const feedback = new EnoentFeedback('/w');
    const event = {
      toolName: 'read_code_block',
      input: { file_path: 'missing.ts', start_line: 1 },
      isError: false,
      content: [{ type: 'text', text: '{"status":"error","code":"FILE_NOT_FOUND","message":"ENOENT"}' }],
    } as never;
    feedback.afterRead(event);
    feedback.afterRead(event);
    // The 3rd guess in that directory is blocked (the tracker counted 2 misses).
    const blocked = feedback.guardRead({
      toolName: 'read_code_block', input: { file_path: 'other.ts', start_line: 1 },
    } as never);
    expect(blocked?.block).toBe(true);
  });
});

describe('SA4E-445 A6 — the agent run exposes the task id and the files it read', () => {
  beforeEach(() => { resetAgentRuns(); });

  it('finds the run of a worker TAB', () => {
    getAgentRuns().open({
      runId: 'run-9', tabId: 'worker-9', taskId: 'task-9', parentTabId: 'tab-coordinator',
      role: 'qa-agent', scope: 'e2e/src', title: 'qa-agent → e2e/src', round: 1, attempt: 1,
      startedAt: new Date().toISOString(), filesCovered: [],
    });
    expect(getAgentRuns().getByTab('worker-9')?.taskId).toBe('task-9');
    expect(resolveTaskId('worker-9')).toBe('task-9');
  });

  it('keeps an unknown id unchanged (a real task id stays a task id)', () => {
    expect(resolveTaskId('task-unknown')).toBe('task-unknown');
  });

  it('exposes the task id in the peer_agents row', () => {
    const row = toAgentStateRow({
      runId: 'run-9', tabId: 'worker-9', taskId: 'task-9', parentTabId: 'tab-coordinator',
      role: 'qa-agent', scope: 'e2e/src', title: 'qa-agent → e2e/src', round: 1, attempt: 1,
      startedAt: new Date().toISOString(), filesCovered: ['a.ts'],
    });
    expect(row.taskId).toBe('task-9');
    expect(row.filesCovered).toBe(1);
  });
});

describe('SA4E-445 A7 — grep / find never expose the internal metadata', () => {
  it('detects the internal metadata paths', () => {
    expect(isInternalPath('.pi/sessions/x.jsonl')).toBe(true);
    expect(isInternalPath('C:\\ws\\.pi\\sessions\\x.jsonl')).toBe(true);
    expect(isInternalPath('.code-intel-uat-48731/index.db')).toBe(true);
    expect(isInternalPath('src/my.pi.file.ts')).toBe(false);
    expect(isInternalPath('src/pi-coding-tools.ts')).toBe(false);
  });

  it('filters the internal lines of a grep result', () => {
    const text = ['src/a.ts:10: const a = 1', '.pi/sessions/x.jsonl:3: secret', 'src/b.ts:4: const b = 2'].join('\n');
    const filtered = filterInternalLines(text, isInternalGrepLine);
    expect(filtered).toContain('src/a.ts:10');
    expect(filtered).not.toContain('.pi/sessions');
  });

  it('filters the internal lines of a find result', () => {
    const text = ['src/a.ts', '.pi/sessions/x.jsonl', '.code-intel/index.db'].join('\n');
    const filtered = filterInternalLines(text, isInternalFindLine);
    expect(filtered).toContain('src/a.ts');
  });

  it('has a stable empty-result text', () => {
    expect(EMPTY_INTERNAL_FILTERED_TEXT.length).toBeGreaterThan(0);
  });
});

describe('SA4E-445 A8 — the persona fallback keeps every section and is cached', () => {
  it('keeps EVERY markdown heading of the persona', () => {
    const persona = ['# Role', 'intro', '## Step 1', 'a'.repeat(500), '## Step 2', 'b'.repeat(500), '## Step 9', 'c'.repeat(500)].join('\n');
    const out = compressSectionsDeterministically(persona, 200);
    expect(out).toContain('## Step 1');
    expect(out).toContain('## Step 2');
    expect(out).toContain('## Step 9');
    expect(out.length).toBeLessThan(persona.length);
  });

  it('cuts the head of a persona WITHOUT headings (unchanged behaviour)', () => {
    const out = compressSectionsDeterministically('q'.repeat(40000), 450);
    expect(out.split('\n')[0]!.length).toBe(450 * 4);
    expect(out).toContain('truncated');
  });

  it('caches the FALLBACK (the 30 s LLM timeout is paid once)', async () => {
    const persona = `## A\n${'x'.repeat(20000)}\n## B\n${'y'.repeat(20000)}`;
    const llm = { chat: vi.fn(async () => { throw new Error('timeout'); }) };
    const first = await compressPersona(persona, 300, llm as never);
    const second = await compressPersona(persona, 300, llm as never);
    expect(llm.chat).toHaveBeenCalledTimes(1);
    expect(second).toBe(first);
  });

  it('inherits the detected context window of a tab with the SAME model', () => {
    const registry = new PeerRegistry();
    registry.register('tab-coordinator', {
      workspaceRoot: '/ws', providerId: 'lmstudio', configuredModelId: 'qwen-text', model: 'qwen-text',
      activeAgentId: 'sm', agentName: 'sm-agent', role: 'sm-agent', capabilities: [], status: 'idle',
      nCtxDetected: 16384,
    } as never);
    expect(registry.detectedNCtxForModel('qwen-text')).toBe(16384);
    expect(registry.detectedNCtxForModel('other-model')).toBeUndefined();
  });
});

describe('SA4E-445 A9 — the thinking digest never lands in the visible assistant text', () => {
  let workspace = '';

  beforeEach(() => { workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-a9-')); });
  afterEach(() => { fs.rmSync(workspace, { recursive: true, force: true }); });

  it('does NOT append the digest to an assistant message that already has text', () => {
    const messages = [{
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: 'I read backend/src/a.ts:10 and confirmed the bug.' },
        { type: 'text', text: 'The answer for the user.' },
      ],
    }] as never[];
    const { messages: out } = compactHistoricalThinkingToTempKb(messages, { sessionId: 'tab-1', workspaceRoot: workspace });
    const content = (out[0] as { content: Array<Record<string, unknown>> }).content;
    const text = content.filter((b) => b.type === 'text').map((b) => String(b.text)).join('\n');
    expect(text).toBe('The answer for the user.');
    expect(text).not.toContain('[THINKING DIGEST');
  });

  it('keeps the digest when the assistant message has NO visible content', () => {
    const messages = [{
      role: 'assistant',
      content: [{ type: 'thinking', thinking: 'I read backend/src/a.ts:10 and confirmed the bug.' }],
    }] as never[];
    const { messages: out } = compactHistoricalThinkingToTempKb(messages, { sessionId: 'tab-1', workspaceRoot: workspace });
    const content = (out[0] as { content: Array<Record<string, unknown>> }).content;
    const text = content.filter((b) => b.type === 'text').map((b) => String(b.text)).join('\n');
    expect(text).toContain('[THINKING DIGEST');
  });
});
