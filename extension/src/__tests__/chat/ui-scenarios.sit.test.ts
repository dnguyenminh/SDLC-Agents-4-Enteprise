/**
 * SA4E-85 — SIT (System Integration) scenarios (logic-level).
 * Split from ui-scenarios.manual.test.ts to satisfy the ≤200-lines rule.
 * STC references preserved verbatim (SIT-01 … SIT-05).
 */

import { describe, test, expect, vi } from 'vitest';
import { ContextUsageTracker } from '../../chat-panel/context-usage-tracker';
import { SessionManager } from '../../chat/engine/SessionManager';
import type { KnowledgeClient } from '../../knowledge-client';
import { JsonRpcClient } from '../../chat/ipc/jsonRpcClient';

describe('SIT: System Integration (Logic)', () => {
  const TS = '2026-01-01T00:00:00Z';

  function mockKbClient(threads: any[] = [], messages: any[] = [], created: any = { thread_id: 't-new', created_at: TS }) {
    return {
      listThreads: vi.fn().mockResolvedValue(threads),
      createThread: vi.fn().mockResolvedValue(created),
      getMessages: vi.fn().mockResolvedValue(messages),
    } as unknown as KnowledgeClient;
  }

  // STC Reference: SIT-01 — Full pipeline: prompt -> session -> hydrated messages
  test('full pipeline: session resolves thread and hydrates messages from KB', async () => {
    const kb = mockKbClient([], [{ id: 'm-1', role: 'user', content: 'hello', timestamp: TS, agent_id: 'DEV' }]);
    const sm = new SessionManager('/ws', kb);

    const session = await sm.ensureSession();
    expect(session.thread_id).toBe('t-new');
    expect(kb.createThread).toHaveBeenCalledTimes(1);

    // ensureSession is idempotent — cached, no second create
    await sm.ensureSession();
    expect(kb.createThread).toHaveBeenCalledTimes(1);

    const hydrated = await sm.getSessionMessages();
    expect(hydrated?.threadId).toBe('t-new');
    expect(hydrated?.messages).toHaveLength(1);
    expect(hydrated?.messages[0]).toMatchObject({ role: 'user', content: 'hello', agentId: 'DEV' });
  });

  // STC Reference: SIT-02 — IPC reconnect after service restart
  async function ipcMatchedAndGarbage() {
    const client = new JsonRpcClient(50);
    const { message, promise } = client.createRequest('tools/list', {});
    expect(client.pendingCount).toBe(1);
    const parsed = JSON.parse(message);
    expect(parsed.method).toBe('tools/list');
    const handled = client.handleResponse(JSON.stringify({ jsonrpc: '2.0', id: parsed.id, result: { tools: [] } }));
    expect(handled).toBe(true);
    await expect(promise).resolves.toEqual({ tools: [] });
    expect(client.pendingCount).toBe(0);
    // Unmatched/garbage responses are ignored without throwing
    expect(client.handleResponse('not-json')).toBe(false);
    expect(client.handleResponse(JSON.stringify({ jsonrpc: '2.0', id: 999, result: null }))).toBe(false);
  }

  async function ipcTimeoutAndDisconnect() {
    // Timeout: pending request rejects after timeoutMs
    const slow = new JsonRpcClient(20);
    const t = slow.createRequest('slow/method', {});
    await expect(t.promise).rejects.toThrow(/timeout/);
    expect(slow.pendingCount).toBe(0);
    // Disconnect: rejectAll fails every pending request (reconnect path clears state)
    const dropped = new JsonRpcClient(10_000);
    const p1 = dropped.createRequest('a', {});
    const p2 = dropped.createRequest('b', {});
    dropped.rejectAll('connection lost');
    await expect(p1.promise).rejects.toThrow('connection lost');
    await expect(p2.promise).rejects.toThrow('connection lost');
    expect(dropped.pendingCount).toBe(0);
  }

  test('IPC: JSON-RPC matches responses by id, times out, and rejects all on disconnect', async () => {
    await ipcMatchedAndGarbage();
    await ipcTimeoutAndDisconnect();
  });

  // STC Reference: SIT-03 — Concurrent users on same workspace
  test('concurrent sessions: two SessionManagers stay isolated', async () => {
    const kbA = mockKbClient(
      [{ thread_id: 't-A', status: 'active', created_at: TS, updated_at: '2026-01-01T00:01:00Z' }],
      [{ id: 'm-A', role: 'user', content: 'from A', timestamp: TS }]);
    const kbB = mockKbClient(
      [{ thread_id: 't-B', status: 'active', created_at: TS, updated_at: '2026-01-01T00:02:00Z' }],
      [{ id: 'm-B', role: 'assistant', content: 'from B', timestamp: TS }]);
    const smA = new SessionManager('/ws', kbA);
    const smB = new SessionManager('/ws', kbB);
    const [sA, sB] = await Promise.all([smA.ensureSession(), smB.ensureSession()]);
    expect(sA.thread_id).toBe('t-A');
    expect(sB.thread_id).toBe('t-B');
    const [msgsA, msgsB] = await Promise.all([smA.getSessionMessages(), smB.getSessionMessages()]);
    expect(msgsA?.messages[0].content).toBe('from A');
    expect(msgsB?.messages[0].content).toBe('from B');
    expect(smA.getSession()?.thread_id).toBe('t-A'); // A's cache untouched by B's activity
  });

  // STC Reference: SIT-04 — Extension activation with no backend
  test('no backend: tracker falls back to default 128k window and stays usable', () => {
    // When engine/provider is offline, detected context window is 0 and the
    // tracker keeps the safe default instead of crashing or zeroing out.
    const tracker = new ContextUsageTracker(); // default 128000
    tracker.updateFromMessages('default', [{ content: 'x'.repeat(4000) }]); // ~1k tokens

    const payload = tracker.getUsagePayload('default');
    expect(payload.maxTokens).toBe(128000);
    expect(payload.total.percentage).toBe(1); // 1000/128000 rounds to 1
    expect(['safe', 'warning', 'critical', 'full']).toContain(payload.total.threshold);
  });

  // STC Reference: SIT-05 — Large context window handling
  test('large context: 100+ tool results tracked without degradation, capped at 100%', () => {
    const tracker = new ContextUsageTracker(200000);
    const started = Date.now();

    for (let i = 0; i < 120; i++) {
      tracker.addToolTokens(`tab-${i % 3}`, 'x'.repeat(500)); // ~125 tokens each
    }

    const elapsed = Date.now() - started;
    expect(elapsed).toBeLessThan(2000); // must not freeze the host

    const payload = tracker.getUsagePayload('tab-0');
    expect(payload.total.tokens).toBeGreaterThan(0);
    expect(payload.total.percentage).toBeLessThanOrEqual(100);

    // Overflow is clamped, never above 100%
    const overflow = new ContextUsageTracker(1000);
    overflow.updateFromMessages('big', [{ content: 'x'.repeat(100000) }]); // ~25k tokens on 1k window
    expect(overflow.getUsagePayload('big').total.percentage).toBe(100);
  });
});