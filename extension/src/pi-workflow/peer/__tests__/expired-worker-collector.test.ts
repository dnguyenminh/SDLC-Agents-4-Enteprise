/**
 * SA4E-445 fix #4a — a worker whose blocking wait expired must NOT vanish.
 *
 * UAT 2026-11-26: the blocking spawn waits 10 minutes. A slower worker is
 * settled with PEER_006 and the spawn path only stored the findings when
 * `!sendResult.error && sendResult.reply` — so the result of every worker
 * slower than the timeout was thrown away (no KB entry, no index row, no
 * notice). This suite drives the REAL spawn path with a 50 ms blocking
 * timeout and asserts that the late result is stored and announced.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { makeHarness, metaFor, TEST_WORKSPACE_ROOT } from '../../../__tests__/peer/helpers.js';
import { buildPeerSpawnParallelTool } from '../tab-tools.js';
import { setWorkerFindingsKb } from '../worker-findings-kb-port.js';
import { readWorkerFindingsIndex } from '../../session-host/worker-findings-index.js';
import { LATE_WORKER_NOTICE } from '../expired-worker-collector.js';
import { getAgentRuns, resetAgentRuns } from '../agent-runs.js';
import { scopeOwner } from '../scope-ownership.js';

/** The report the slow worker finally produces. */
const REPORT = [
  '## Report',
  '',
  '`backend/src/admin/routes/user.router.ts:10` — page size is unbounded — parseInt without a cap',
].join('\n');

/** Fake KB — mem_ingest returns a sequential id like the backend. */
const makeKb = () => {
  let next = 500;
  return { callTool: vi.fn(async (name: string) => (name === 'mem_ingest' ? `Knowledge entry created: id=${++next}` : 'ok')) };
};

const parse = (res: unknown): any => JSON.parse((res as { content: Array<{ text: string }> }).content[0].text);

/** Sleep helper (the worker is slower than the blocking timeout). */
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

afterEach(() => setWorkerFindingsKb(undefined));
beforeEach(() => resetAgentRuns());

describe('SA4E-445 fix #4a — expired blocking wait still collects the result', () => {
  it('stores the late findings and tells the coordinator', async () => {
    setWorkerFindingsKb(makeKb());
    const tab = 'tab-slow-report';
    const h = makeHarness({
      promptTurn: vi.fn(async () => {
        await sleep(150);
        return { text: REPORT, toolCalls: [{ name: 'read_code_block' }, { name: 'grep' }, { name: 'ls' }], stopReason: 'stop' };
      }),
    });
    h.registry.register(tab, metaFor(tab));

    const res = await buildPeerSpawnParallelTool(tab, h.bus).execute('call-slow', {
      workers: [{ role: 'security-agent', task: 'review backend/src', title: 'security-agent → backend/src', timeoutMs: 50 }],
    });
    const worker = parse(res).results[0];
    expect(worker.status).toBe('running');
    expect(worker.output).toBe('');

    // The collector finishes the job in the background.
    await vi.waitFor(() => {
      expect(h.wrappedPrompts.some((p) => p.includes(LATE_WORKER_NOTICE))).toBe(true);
    }, { timeout: 5000, interval: 20 });

    const rows = readWorkerFindingsIndex(tab, TEST_WORKSPACE_ROOT);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0]!.kbId).not.toBeNull();
    expect(rows[0]!.scope).toBe('security-agent → backend/src');
    const notice = h.wrappedPrompts.find((p) => p.includes(LATE_WORKER_NOTICE))!;
    expect(notice).toContain('#');
  });

  it('records a GAP row (not silence) when the late worker produced no finding', async () => {
    setWorkerFindingsKb(makeKb());
    const tab = 'tab-slow-gap';
    const h = makeHarness({
      promptTurn: vi.fn(async () => {
        await sleep(150);
        return { text: 'Tôi sẽ bắt đầu phân tích vùng backend/src.', toolCalls: [{ name: 'ls' }, { name: 'grep' }, { name: 'read' }], stopReason: 'stop' };
      }),
    });
    h.registry.register(tab, metaFor(tab));

    await buildPeerSpawnParallelTool(tab, h.bus).execute('call-slow-gap', {
      workers: [{ role: 'security-agent', task: 'review backend/src', title: 'security-agent → backend/src', timeoutMs: 50 }],
    });

    await vi.waitFor(() => {
      expect(readWorkerFindingsIndex(tab, TEST_WORKSPACE_ROOT).length).toBeGreaterThan(0);
    }, { timeout: 5000, interval: 20 });
    const row = readWorkerFindingsIndex(tab, TEST_WORKSPACE_ROOT)[0]!;
    expect(row.error).toContain('GAP');
  });

  // SA4E-445 fix #7: a late worker that DIED must release its scope — the
  // parent may recreate the agent once (the death budget stops the loop).
  // Without this the scope stayed owned FOREVER: neither the recreate nor a
  // later legitimate review of that scope could ever claim it.
  it('releases the scope when the late worker died (the parent may recreate it)', async () => {
    const tab = 'tab-slow-dead';
    const h = makeHarness({
      promptTurn: vi.fn(async () => {
        await sleep(150);
        throw new Error('session turn failed');
      }),
    });
    h.registry.register(tab, metaFor(tab));

    await buildPeerSpawnParallelTool(tab, h.bus).execute('call-slow-dead', {
      workers: [{ role: 'security-agent', task: 'review backend/src', title: 'security-agent → backend/src', timeoutMs: 50, scope: 'backend/src' }],
    });

    await vi.waitFor(() => {
      const runs = getAgentRuns().list({ parentTabId: tab });
      expect(runs.length).toBeGreaterThan(0);
      expect(runs[0]!.state).toBe('dead');
    }, { timeout: 5000, interval: 20 });

    // The scope is free again — the parent may recreate the agent once.
    expect(scopeOwner('backend/src')).toBeUndefined();
  });
});
