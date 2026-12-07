/**
 * SA4E-445: peer_wait (blocking wait primitive) + coordinator gate (deny
 * poll/discover peer tools while W awaits its spawned children).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { buildPeerListTool, buildPeerStatusTool, buildPeerWaitTool } from '../tools.js';
import { registerChildren, resetChildren } from '../worker-children.js';

afterEach(() => { resetChildren(); vi.restoreAllMocks(); });

function fakeBus(states: Record<string, string>) {
  const tasks = {
    get: (id: string) => (states[id] ? { state: states[id] } : undefined),
    awaitTerminal: vi.fn(async (id: string) => ({ taskId: id, state: states[id] ?? 'completed' })),
  };
  const bus = {
    deps: { tasks },
    status: vi.fn((taskId: string) => {
      const st = states[taskId];
      if (!st) { const e = new Error('task not found'); (e as any).details = {}; throw e; }
      return { taskId, state: st, reply: st === 'completed' ? 'the reply' : undefined, toTabId: 't1' };
    }),
    list: vi.fn(() => ({ peers: [{ tabId: 't1', role: 'dev-agent' }] })),
  } as unknown as import('../bus.js').PeerBus;
  return bus;
}
const body = (r: unknown): string => JSON.stringify(r);

describe('peer_wait (blocking wait primitive)', () => {
  it('returns the TERMINAL result (wrapped reply) after blocking', async () => {
    const bus = fakeBus({ t1: 'completed' });
    const tool = buildPeerWaitTool('W', bus);
    const r = await tool.execute('id', { taskId: 't1' });
    expect(body(r)).toContain('the reply');
    expect(body(r)).toContain('PEER REPLY');
  });

  it('reports "still running" when the wait budget expires (never hangs the turn)', async () => {
    const bus = fakeBus({ t1: 'running' });
    const tool = buildPeerWaitTool('W', bus);
    const r = await tool.execute('id', { taskId: 't1' });
    expect(body(r)).toContain('still running');
  });

  it('is ownership-checked (non-owner gets the PEER_008 envelope)', async () => {
    const bus = fakeBus({});
    const tool = buildPeerWaitTool('W', bus);
    const r = await tool.execute('id', { taskId: 't1' });
    expect(body(r)).toContain('error');
  });
});

describe('coordinator gate (deny poll while awaiting children)', () => {
  it('DENIES peer_status with a steer message while children are pending', async () => {
    registerChildren('W', 'orig', ['c1']);
    const bus = fakeBus({ c1: 'running', orig: 'running' });
    const tool = buildPeerStatusTool('W', bus);
    const r = await tool.execute('id', { taskId: 'orig' });
    expect(body(r)).toContain('COORDINATOR-GATE');
    expect(body(r)).toContain('worker_findings_recall');
  });

  it('DENIES peer_list the same way', async () => {
    registerChildren('W', 'orig', ['c1']);
    const bus = fakeBus({ c1: 'running' });
    const tool = buildPeerListTool('W', bus);
    const r = await tool.execute('id', {});
    expect(body(r)).toContain('COORDINATOR-GATE');
  });

  it('does NOT deny when there are no pending children', async () => {
    const bus = fakeBus({ t1: 'completed' });
    const tool = buildPeerStatusTool('W', bus);
    const r = await tool.execute('id', { taskId: 't1' });
    expect(body(r)).not.toContain('COORDINATOR-GATE');
    expect(body(r)).toContain('the reply');
  });

  it('gate lifts after children settle (state-driven)', async () => {
    registerChildren('W', 'orig', ['c1']);
    const states: Record<string, string> = { c1: 'running', orig: 'running' };
    const bus = fakeBus(states);
    const tool = buildPeerStatusTool('W', bus);
    expect(body(await tool.execute('id', { taskId: 'orig' }))).toContain('COORDINATOR-GATE');
    states.c1 = 'completed'; // child settled → pending map drains via task state
    expect(body(await tool.execute('id', { taskId: 'orig' }))).not.toContain('COORDINATOR-GATE');
  });
});