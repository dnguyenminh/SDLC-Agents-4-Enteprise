/**
 * SA4E-445 v2.6 — worker_findings_recall tool: validation, session binding,
 * KB-unavailable error, allowlist membership and headroom-brake exemption.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildWorkerFindingsRecallTool } from '../worker-findings-tool.js';
import { setWorkerFindingsKb } from '../worker-findings-kb-port.js';
import { appendWorkerFindingsIndex } from '../../session-host/worker-findings-index.js';
import { PEER_TOOL_NAMES } from '../constants.js';
import { createRepetitiveToolCallGuard } from '../../session-host/repetitive-tool-call-guard.js';
import type { PeerBus } from '../bus.js';

const busFor = (workspaceRoot: string) =>
  ({ deps: { registry: { getEntry: () => ({ workspaceRoot }) } } }) as unknown as PeerBus;
const decode = (res: unknown) => (res as { details: any }).details;

describe('worker_findings_recall tool', () => {
  afterEach(() => setWorkerFindingsKb(undefined));

  it('is in the session tool allowlist (SDK drops non-allowlisted custom tools)', () => {
    expect(PEER_TOOL_NAMES).toContain('worker_findings_recall');
  });

  it('rejects an empty query with PEER_010', async () => {
    const tool = buildWorkerFindingsRecallTool('tab-a', busFor('/ws'));
    expect(decode(await tool.execute('c1', { query: '  ' })).error.code).toBe('PEER_010');
  });

  it('reads ONLY the calling tab index and returns the recalled text', async () => {
    const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-tool-'));
    try {
      appendWorkerFindingsIndex('tab-a', ws, { kbId: 5, role: 'dev-agent', scope: 's', round: 1, verifier: false, chars: 3, createdAt: 'x' });
      appendWorkerFindingsIndex('tab-b', ws, { kbId: 6, role: 'dev-agent', scope: 's', round: 1, verifier: false, chars: 3, createdAt: 'x' });
      const callTool = vi.fn(async (_n: string, a: Record<string, unknown>) => `content of #${a.id}`);
      setWorkerFindingsKb({ callTool });
      const out = decode(await buildWorkerFindingsRecallTool('tab-a', busFor(ws)).execute('c2', { query: 'bugs' }));
      expect(out.usedIds).toEqual([5]);
      expect(callTool).toHaveBeenCalledTimes(1);
      expect(callTool).toHaveBeenCalledWith('mem_get', { id: 5 });
    } finally {
      fs.rmSync(ws, { recursive: true, force: true });
    }
  });

  it('reports KB_UNAVAILABLE when no KB port is registered', async () => {
    const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-tool-'));
    try {
      appendWorkerFindingsIndex('tab-a', ws, { kbId: 5, role: 'r', scope: 's', round: 1, verifier: false, chars: 3, createdAt: 'x' });
      const out = decode(await buildWorkerFindingsRecallTool('tab-a', busFor(ws)).execute('c3', { query: 'bugs' }));
      expect(out.gaps.join(' ')).toContain('recall failed');
    } finally {
      fs.rmSync(ws, { recursive: true, force: true });
    }
  });

it('v2.7: no tool-call or headroom brake by default; the brakes are opt-in only', () => {
    const session = { abort: vi.fn(async () => {}) };
    const run = (guard: ReturnType<typeof createRepetitiveToolCallGuard>) => {
      for (let i = 0; i < 40; i++) {
        guard.observe({ type: 'tool_execution_start', toolName: 'read_code_block', toolCallId: `t${i}`, args: { i } });
        guard.observe({ type: 'tool_execution_end', toolName: 'read_code_block', toolCallId: `t${i}`, result: 'x'.repeat(4000) });
      }
      return guard;
    };
    // 90/100 tokens already used + 40 calls — far past the old 70% / 25-call brakes.
    expect(run(createRepetitiveToolCallGuard(session, {} as never, { usableTokens: 100, initialTokens: 90 })).isTripped()).toBe(false);
    const optIn = run(createRepetitiveToolCallGuard(session, {} as never, { usableTokens: 100, initialTokens: 90, enforceTurnBudgets: true }));
    expect(optIn.getTripMessage()).toContain('TOKEN_HEADROOM_REACHED');
  });

  it('v2.8: unwraps the MCP envelope from mem_get (plain markdown body)', async () => {
    const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-tool-'));
    try {
      appendWorkerFindingsIndex('tab-a', ws, { kbId: 5, role: 'dev-agent', scope: 's', round: 1, verifier: false, chars: 3, createdAt: 'x' });
      // McpBridge.callTool returns the MCP envelope as a JSON string.
      const envelope = JSON.stringify({ content: [{ type: 'text', text: '#5 [WORKER_FINDING] dev-agent → s\n- 🔴 bug at file.ts:1 — null pointer' }] });
      setWorkerFindingsKb({ callTool: vi.fn(async () => envelope) });
      const out = decode(await buildWorkerFindingsRecallTool('tab-a', busFor(ws)).execute('c2', { query: 'bugs' }));
      // The recalled text must contain the clean markdown, NOT the JSON envelope.
      expect(out.usedIds).toEqual([5]);
      expect(out.text).toContain('null pointer');
      expect(out.text).not.toContain('"content"');
      expect(out.text).not.toContain('"type":"text"');
    } finally {
      fs.rmSync(ws, { recursive: true, force: true });
    }
  });

  it('v2.8: handles a plain-text (non-envelope) mem_get response too', async () => {
    const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-tool-'));
    try {
      appendWorkerFindingsIndex('tab-a', ws, { kbId: 5, role: 'dev-agent', scope: 's', round: 1, verifier: false, chars: 3, createdAt: 'x' });
      setWorkerFindingsKb({ callTool: vi.fn(async () => '#5 [WORKER_FINDING] dev-agent → s\n- 🔴 bug at file.ts:1 — null pointer') });
      const out = decode(await buildWorkerFindingsRecallTool('tab-a', busFor(ws)).execute('c2', { query: 'bugs' }));
      expect(out.usedIds).toEqual([5]);
      expect(out.text).toContain('null pointer');
    } finally {
      fs.rmSync(ws, { recursive: true, force: true });
    }
  });

  it('v2.8: reports a system gap (not "NO RELEVANT FINDINGS") when mem_get returns empty text', async () => {
    const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-tool-'));
    try {
      appendWorkerFindingsIndex('tab-a', ws, { kbId: 5, role: 'dev-agent', scope: 's', round: 1, verifier: false, chars: 3, createdAt: 'x' });
      setWorkerFindingsKb({ callTool: vi.fn(async () => JSON.stringify({ content: [{ type: 'text', text: '' }] })) });
      const out = decode(await buildWorkerFindingsRecallTool('tab-a', busFor(ws)).execute('c2', { query: 'bugs' }));
      // Must distinguish "system issue" from "worker has no relevant finding".
      expect(out.text).toContain('RECALL ERROR');
      expect(out.text).toContain('system issue');
      expect(out.text).not.toContain('NO RELEVANT FINDINGS');
    } finally {
      fs.rmSync(ws, { recursive: true, force: true });
    }
  });

  it('Y5: pickParts returns immediately (no LLM call) when the body is <= cap', async () => {
    const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-y5-'));
    try {
      appendWorkerFindingsIndex('tab-a', ws, { kbId: 5, role: 'dev-agent', scope: 's', round: 1, verifier: false, chars: 3, createdAt: 'x' });
      // Short body (< cap) — the LLM selector must NEVER be invoked (no 20 s timeout).
      setWorkerFindingsKb({ callTool: vi.fn(async () => '#5 [WORKER_FINDING] dev-agent \u2192 s\n- short body') });
      const chat = vi.fn(async () => { throw new Error('llm.chat must not be called when body <= cap'); });
      const llm = { chat } as unknown as Parameters<typeof buildWorkerFindingsRecallTool>[2];
      const out = decode(await buildWorkerFindingsRecallTool('tab-a', busFor(ws), llm).execute('c2', { query: 'bugs' }));
      expect(out.usedIds).toEqual([5]);
      expect(chat).not.toHaveBeenCalled();
    } finally {
      fs.rmSync(ws, { recursive: true, force: true });
    }
  });
});
