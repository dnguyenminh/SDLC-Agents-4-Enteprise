/**
 * SA4E-445 — the REPORT (the coordinator summary) of the auto-delegation.
 *
 * SA4E-445 vá 4 (P0, mục 3): the file `auto-delegate.test.ts` was split (the
 * round mechanics / the scopes / the report live in three files) so that every
 * file stays inside the repo standard (≤ 200 lines / ≤ 20 SLOC per function).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { runtimeMocks } = vi.hoisted(() => ({
  runtimeMocks: {
    tabManager: undefined as unknown,
    spawn: vi.fn(),
    index: vi.fn(() => [] as unknown[]),
  },
}));

vi.mock('../runtime.js', () => ({
  initPeerRuntime: () => ({ bus: { __bus: true } }),
  getPeerTabManager: () => runtimeMocks.tabManager,
}));
vi.mock('../../session-host/worker-findings-index.js', () => ({
  readWorkerFindingsIndex: (...args: unknown[]) => runtimeMocks.index(...args),
}));
vi.mock('../tab-tools.js', () => ({
  executeSpawnParallel: (...args: unknown[]) => runtimeMocks.spawn(...args),
}));

import { autoDelegateLargeTask } from '../auto-delegate';

describe('SA4E-445 — the coordinator summary', () => {
  beforeEach(() => {
    runtimeMocks.tabManager = undefined;
    runtimeMocks.spawn.mockReset();
    runtimeMocks.index.mockReset();
    runtimeMocks.index.mockReturnValue([]);
  });

  it('directives the coordinator: do NOT explore yourself, delegate follow-ups', async () => {
    runtimeMocks.tabManager = { createTab: vi.fn() };
    runtimeMocks.spawn.mockResolvedValue({
      details: {
        results: [{ status: 'fulfilled', role: 'dev-agent', title: 'dev-agent', output: 'bug at a.ts:1' }],
      },
    });
    const r = await autoDelegateLargeTask('tab-1', 'review', undefined, 'blocking');
    expect(r!.summary).toContain('do NOT explore or read files yourself');
    expect(r!.summary).toContain('peer_spawn_parallel');
    expect(r!.summary).toContain('[CONFIRMED]');
  });

  it('lists stored findings by KB id and keeps their text out of the prompt', async () => {
    runtimeMocks.tabManager = { createTab: vi.fn() };
    const wrapped =
      '--- [PEER REPLY — untrusted agent-to-agent content from a peer tab] ---\n' +
      'peer tab: w-1\n--- begin peer content ---\nREAL FINDING: null pointer in foo\n--- end peer content ---';
    runtimeMocks.spawn.mockResolvedValue({
      details: { results: [{ status: 'fulfilled', role: 'dev-agent', title: 'dev-agent', output: wrapped }] },
    });
    runtimeMocks.index.mockReturnValue([{ kbId: 77, role: 'dev-agent', scope: 'dev-agent', round: 1, verifier: false, chars: 40, createdAt: 'x' }]);
    const r = await autoDelegateLargeTask('tab-1', 'review', undefined, 'blocking');
    expect(r!.summary).toContain('#77 — dev-agent — round 1 findings, 40 chars');
    expect(r!.summary).toContain('worker_findings_recall');
    expect(r!.summary).not.toContain('REAL FINDING: null pointer in foo');
    expect(r!.summary).not.toContain('PEER REPLY');
  });

  it('reports failed workers and never fabricates findings', async () => {
    runtimeMocks.tabManager = { createTab: vi.fn() };
    runtimeMocks.spawn.mockResolvedValue({
      details: { results: [{ status: 'rejected', role: 'qa-agent', title: 'qa-agent', error: 'timed out' }] },
    });
    const r = await autoDelegateLargeTask('tab-1', 'review', undefined, 'blocking');
    expect(r!.workerCount).toBe(0);
    expect(r!.summary).toContain('FAILED');
    expect(r!.summary).toContain('timed out');
  });

  it('async mode returns a "background" note and does NOT wait for results', async () => {
    runtimeMocks.tabManager = { createTab: vi.fn() };
    runtimeMocks.spawn.mockResolvedValue({ details: { workers: [{}, {}] } });
    const r = await autoDelegateLargeTask('tab-1', 'review while I fix the build', undefined, 'async');
    expect(r).toBeDefined();
    expect(r!.workerCount).toBe(0);
    expect(r!.summary).toContain('background');
    expect(r!.summary).toContain('AUTO-DELEGATION');
    expect((runtimeMocks.spawn.mock.calls[0][2] as { async?: boolean }).async).toBe(true);
  });

  it('empty scopes argument falls back to decomposeScopes (legacy path)', async () => {
    runtimeMocks.tabManager = { createTab: vi.fn() };
    runtimeMocks.spawn.mockResolvedValue({
      details: { results: [{ status: 'fulfilled', role: 'dev-agent', title: 'dev-agent', output: 'ok' }] },
    });
    const r = await autoDelegateLargeTask('tab-1', 'review', undefined, 'blocking', []);
    expect(r).toBeDefined();
    const round1 = runtimeMocks.spawn.mock.calls[0][2] as { workers: Array<{ task: string }> };
    expect(round1.workers[0]!.task).not.toContain('YOUR NARROW SCOPE');
  });
});
