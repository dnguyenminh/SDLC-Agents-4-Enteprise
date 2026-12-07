/**
 * SA4E-445 — auto-delegation for small-tier models (divide-and-conquer rounds).
 *
 * Auto-spawn is model-agnostic: the code spawns workers so the model does not
 * have to call peer_spawn_parallel. It must fail open (never block a turn).
 *
 * UAT lesson (export 212139): ONE round of 2 workers is not enough — workers
 * fail (timeout / circuit-breaker) and their scope is dropped. The coordinator
 * must run MULTIPLE rounds: round 2 retries failed scopes and VERIFIES
 * successful findings with fresh workers.
 *
 * SA4E-445 vá 4 (P0, mục 3): the file was split (the scope/plan assertions
 * moved to `auto-delegate-scopes.test.ts`) so that every file stays inside the
 * repo standard (≤ 200 lines / ≤ 20 SLOC per function).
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

// SA4E-445 v2.6: the summary reads the coordinator's findings INDEX (KB ids).
vi.mock('../../session-host/worker-findings-index.js', () => ({
  readWorkerFindingsIndex: (...args: unknown[]) => runtimeMocks.index(...args),
}));
vi.mock('../tab-tools.js', () => ({
  executeSpawnParallel: (...args: unknown[]) => runtimeMocks.spawn(...args),
}));

import { autoDelegateLargeTask, resolveDelegationMode } from '../auto-delegate';
import { MAX_DELEGATION_ROUNDS } from '../delegation-rounds';

/** One spawned worker (the fields the tests read). */
interface SpawnedWorker {
  title?: string;
  role?: string;
  task?: string;
  round?: number;
  headless?: boolean;
  isVerifier?: boolean;
  readOnly?: boolean;
}

/** The workers of one spawn call. */
function workersOf(call: number): SpawnedWorker[] {
  return (runtimeMocks.spawn.mock.calls[call][2] as { workers: SpawnedWorker[] }).workers;
}

/** Round 1: two workers that found something (the happy path). */
function mockRound1Success(): void {
  runtimeMocks.tabManager = { createTab: vi.fn() };
  runtimeMocks.spawn.mockResolvedValue({
    details: {
      summary: 'Parallel execution completed: 2/2 workers succeeded.',
      results: [
        { status: 'fulfilled', role: 'dev-agent', title: 'dev-agent', output: 'found bug at src/a.ts:1' },
        { status: 'fulfilled', role: 'qa-agent', title: 'qa-agent', output: 'missing test for X' },
      ],
    },
  });
}

/** Round 1: one worker found a bug, the other timed out. */
function mockRound1OneFails(): void {
  runtimeMocks.tabManager = { createTab: vi.fn() };
  runtimeMocks.spawn.mockResolvedValueOnce({
    details: {
      results: [
        { status: 'fulfilled', role: 'dev-agent', title: 'dev-agent', output: 'bug at src/a.ts:1' },
        { status: 'rejected', role: 'qa-agent', title: 'qa-agent', error: 'timed out' },
      ],
    },
  });
}

/** Round 2: the survivor is verified, the dead agent is recreated. */
function mockRound2VerifyAndRecreate(): void {
  runtimeMocks.spawn.mockResolvedValueOnce({
    details: {
      results: [
        { status: 'fulfilled', role: 'dev-agent', title: 'dev-agent (verify)', output: '[CONFIRMED] bug at src/a.ts:1 — line 3 evidence' },
        { status: 'fulfilled', role: 'qa-agent', title: 'qa-agent (retry)', output: 'FAILED scope now covered: missing test for X' },
      ],
    },
  });
}

describe('SA4E-445 resolveDelegationMode', () => {
  it('async by default (P3.5: parent works in parallel with workers)', () => {
    expect(resolveDelegationMode('phối hợp team review project để tìm lỗi')).toBe('async');
    expect(resolveDelegationMode('audit the whole backend')).toBe('async');
  });

  it('blocking when the task explicitly asks to wait for results', () => {
    expect(resolveDelegationMode('review the project, wait for the findings')).toBe('blocking');
    expect(resolveDelegationMode('audit X, tổng hợp ngay')).toBe('blocking');
  });
});

describe('SA4E-445 autoDelegateLargeTask — divide-and-conquer rounds', () => {
  beforeEach(() => {
    runtimeMocks.tabManager = undefined;
    runtimeMocks.spawn.mockReset();
    runtimeMocks.index.mockReset();
    runtimeMocks.index.mockReturnValue([]);
  });

  it('returns undefined when no tab manager (tests / degraded) — fail-open', async () => {
    const r = await autoDelegateLargeTask('tab-1', 'review the whole project', undefined, 'blocking');
    expect(r).toBeUndefined();
    expect(runtimeMocks.spawn).not.toHaveBeenCalled();
  });

  it('round 1 review + round 2 verifiers: the summary names both rounds', async () => {
    mockRound1Success();
    const r = await autoDelegateLargeTask('tab-1', 'review the whole project', undefined, 'blocking');
    expect(r).toBeDefined();
    expect(runtimeMocks.spawn).toHaveBeenCalledTimes(2);
    expect(r!.workerCount).toBe(4);
    expect(r!.summary).toContain('AUTO-DELEGATION');
    expect(r!.summary).toContain('Divide-and-conquer: 2 round(s)');
    expect(r!.summary).toContain('ROUND 1');
    expect(r!.summary).toContain('ROUND 2');
    expect(r!.summary).toContain('dev-agent (verify)');
  });

  it('the raw findings never enter the coordinator prompt (KB + index only)', async () => {
    mockRound1Success();
    const r = await autoDelegateLargeTask('tab-1', 'review the whole project', undefined, 'blocking');
    expect(r!.summary).not.toContain('src/a.ts:1');
    expect(r!.summary).not.toContain('missing test for X');
  });

  it('the verifiers are visible tabs with the lean verifier host', async () => {
    mockRound1Success();
    await autoDelegateLargeTask('tab-1', 'review the whole project', undefined, 'blocking');
    expect(workersOf(0).every((w) => w.round === 1)).toBe(true);
    expect(workersOf(1).every((w) => w.headless === false)).toBe(true);
    expect(workersOf(1).every((w) => w.isVerifier === true)).toBe(true);
    expect(workersOf(1).every((w) => w.round === 2)).toBe(true);
  });

  it('round 2 retries the failed scope and verifies the succeeded one', async () => {
    mockRound1OneFails();
    mockRound2VerifyAndRecreate();
    const r = await autoDelegateLargeTask('tab-1', 'review the whole project', undefined, 'blocking');
    expect(runtimeMocks.spawn).toHaveBeenCalledTimes(3);
    expect(workersOf(2).map((w) => w.title)).toEqual(['qa-agent (recreate) (verify)']);
    expect(workersOf(2).every((w) => w.isVerifier === true)).toBe(true);
  });

  it('a DEAD agent is recreated (not retried) and the verifier is marked', async () => {
    mockRound1OneFails();
    mockRound2VerifyAndRecreate();
    await autoDelegateLargeTask('tab-1', 'review the whole project', undefined, 'blocking');
    const round2 = workersOf(1);
    const titles = round2.map((w) => w.title);
    expect(titles).toContain('dev-agent (verify)');
    expect(titles).toContain('qa-agent (recreate)');
    expect(round2.find((w) => w.title === 'dev-agent (verify)')!.isVerifier).toBe(true);
    expect(round2.find((w) => w.title === 'qa-agent (recreate)')!.isVerifier).toBeUndefined();
  });

  it('the recreate task carries the failure reason, the verifier the findings', async () => {
    mockRound1OneFails();
    mockRound2VerifyAndRecreate();
    const r = await autoDelegateLargeTask('tab-1', 'review the whole project', undefined, 'blocking');
    const round2 = workersOf(1);
    expect(round2.find((w) => w.title === 'qa-agent (recreate)')!.task).toContain('PREVIOUS ATTEMPT FAILED: timed out');
    expect(round2.find((w) => w.title === 'dev-agent (verify)')!.task).toContain('VERIFY these findings');
    expect(r!.summary).toContain('ROUND 1');
    expect(r!.summary).toContain('DEAD');
    expect(r!.summary).toContain('[CONFIRMED]');
    expect(r!.workerCount).toBe(3);
  });

  it('caps at MAX_DELEGATION_ROUNDS when workers keep failing', async () => {
    runtimeMocks.tabManager = { createTab: vi.fn() };
    runtimeMocks.spawn.mockResolvedValue({
      details: { results: [{ status: 'rejected', role: 'qa-agent', title: 'qa-agent', error: 'timed out' }] },
    });
    const r = await autoDelegateLargeTask('tab-1', 'review', undefined, 'blocking');
    expect(runtimeMocks.spawn).toHaveBeenCalledTimes(MAX_DELEGATION_ROUNDS);
    expect(r!.workerCount).toBe(0);
    expect(r!.summary).toContain('ROUND 3');
    expect(r!.summary).toContain('FAILED');
  });
});
