/**
 * SA4E-445 — the SCOPES + the ASCII plan of the auto-delegation.
 *
 * SA4E-445 vá 4 (P0, mục 3): the plan pins WHICH role owns which scope. The
 * production source trees belong to the dev lens (`dev-agent`), the test trees
 * to the qa lens (`qa-agent`) — the pre-fix table had NO production hint for
 * the dev lens, so every production scope scored 0 and the decider's
 * POSITIONAL order handed the production code to `qa-agent` (LIVE EVIDENCE,
 * session `979fa5f4`).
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

/** One spawned worker (the fields the tests read). */
interface SpawnedWorker {
  title?: string;
  role?: string;
  task?: string;
  readOnly?: boolean;
}

/** The workers of the first spawn call. */
function firstRound(): SpawnedWorker[] {
  return (runtimeMocks.spawn.mock.calls[0][2] as { workers: SpawnedWorker[] }).workers;
}

/** Round 1: one worker per named scope, both fulfilled. */
function mockTwoScopeWorkers(): void {
  runtimeMocks.tabManager = { createTab: vi.fn() };
  runtimeMocks.spawn.mockResolvedValue({
    details: {
      results: [
        { status: 'fulfilled', role: 'dev-agent', title: 'dev-agent', output: 'bug at backend/src/admin:1' },
        { status: 'fulfilled', role: 'qa-agent', title: 'qa-agent', output: 'missing test for export' },
      ],
    },
  });
}

/** The scopes the LLM decider named. */
const NAMED = ['backend/src/admin', 'extension/src/chat-panel'];

describe('SA4E-445 — the scopes of the auto-delegation', () => {
  beforeEach(() => {
    runtimeMocks.tabManager = undefined;
    runtimeMocks.spawn.mockReset();
    runtimeMocks.index.mockReset();
    runtimeMocks.index.mockReturnValue([]);
  });

  it('explicit scopes from the LLM decider override the alphabetical decomposeScopes', async () => {
    mockTwoScopeWorkers();
    const r = await autoDelegateLargeTask('tab-1', 'review the admin area', undefined, 'blocking', NAMED);
    expect(r).toBeDefined();
    expect(firstRound()).toHaveLength(2);
    const titles = firstRound().map((w) => w.title);
    expect(titles).toContain('dev-agent → backend/src/admin');
    // SA4E-445 vá 4 (P0, mục 3): the extension source tree is PRODUCTION code
    // ⇒ the dev lens owns it. The old pin (`qa-agent`) encoded the tie-break
    // of the pre-fix table (the dev lens had NO production hint ⇒ every
    // production scope scored 0 and the decider's positional order won).
    expect(titles).toContain('dev-agent → extension/src/chat-panel');
  });

  it('each worker is scoped to the dir the LLM named', async () => {
    mockTwoScopeWorkers();
    await autoDelegateLargeTask('tab-1', 'review the admin area', undefined, 'blocking', NAMED);
    expect(firstRound()[0]!.task).toContain('backend/src/admin');
    expect(firstRound()[0]!.task).not.toContain('extension/src/chat-panel');
    expect(firstRound()[1]!.task).toContain('extension/src/chat-panel');
  });

  it('the summary carries the compact plan, never the ASCII diagram', async () => {
    mockTwoScopeWorkers();
    const r = await autoDelegateLargeTask('tab-1', 'review the admin area', undefined, 'blocking', NAMED);
    expect(r!.summary).toContain('Plan (already shown to the user)');
    expect(r!.summary).not.toContain('PLAN FIRST');
    expect(r!.summary).toContain('backend/src/admin');
    expect(r!.summary).toContain('extension/src/chat-panel');
  });

  // SA4E-445 fix #5: workers inherit readOnly from the coordinator's accessMode (default 'write').
  it.each([['read-only', true], ['write', false], [undefined, false]] as const)('B1: spawned workers never carry skipPersona; readOnly follows accessMode=%s', async (accessMode, readOnly) => {
    runtimeMocks.tabManager = { createTab: vi.fn() };
    runtimeMocks.spawn.mockResolvedValue({ details: { results: [] } });
    await autoDelegateLargeTask('tab-1', 'review', undefined, 'blocking', ['a/src', 'b/src'], undefined, { accessMode });
    for (const w of firstRound()) {
      expect(w).not.toHaveProperty('skipPersona');
      expect(w.readOnly).toBe(readOnly);
    }
  });

  it('B2: sa-agent is never assigned the e2e scope; workers get their own role lens', async () => {
    runtimeMocks.tabManager = { createTab: vi.fn() };
    runtimeMocks.spawn.mockResolvedValue({ details: { results: [] } });
    await autoDelegateLargeTask(
      'tab-1', 'review', ['security-agent', 'sa-agent', 'dev-agent', 'qa-agent'], 'blocking',
      ['backend/src', 'e2e/src', 'extension/src', 'backend/src/auth'],
    );
    expect(firstRound()).toHaveLength(4);
    const e2e = firstRound().find((w) => w.title?.endsWith('e2e/src'))!;
    expect(e2e.role).toBe('qa-agent');
    expect(e2e.task).toContain('ROLE LENS (qa-agent)');
    expect(firstRound().some((w) => w.role === 'sa-agent' && w.title?.includes('e2e'))).toBe(false);
  });
});

describe('SA4E-445 — the ASCII plan (onPlan)', () => {
  beforeEach(() => {
    runtimeMocks.tabManager = undefined;
    runtimeMocks.spawn.mockReset();
    runtimeMocks.index.mockReset();
    runtimeMocks.index.mockReturnValue([]);
  });

  it.each(['blocking', 'async'] as const)('B4 (%s): onPlan gets the ASCII plan exactly once, BEFORE the first spawn', async (mode) => {
    runtimeMocks.tabManager = { createTab: vi.fn() };
    runtimeMocks.spawn.mockResolvedValue({ details: { results: [] } });
    const onPlan = vi.fn();
    await autoDelegateLargeTask('tab-1', 'review the admin area', undefined, mode, NAMED, { onPlan });
    expect(onPlan).toHaveBeenCalledTimes(1);
    const text = onPlan.mock.calls[0]![0] as string;
    expect(text).toContain('PLAN FIRST');
    expect(text).toContain('dev-agent → backend/src/admin');
    // SA4E-445 vá 4 (P0, mục 3): the extension tree is production code ⇒ dev.
    expect(text).toContain('dev-agent → extension/src/chat-panel');
    expect(onPlan.mock.invocationCallOrder[0]!).toBeLessThan(runtimeMocks.spawn.mock.invocationCallOrder[0]!);
  });

  it('B4: a throwing onPlan is logged but delegation still happens', async () => {
    runtimeMocks.tabManager = { createTab: vi.fn() };
    runtimeMocks.spawn.mockResolvedValue({ details: { results: [] } });
    const onPlan = vi.fn(() => { throw new Error('ui down'); });
    const r = await autoDelegateLargeTask('tab-1', 'review', undefined, 'blocking', ['a/src'], { onPlan });
    expect(onPlan).toHaveBeenCalledTimes(1);
    expect(runtimeMocks.spawn).toHaveBeenCalled();
    expect(r).toBeDefined();
  });
});
