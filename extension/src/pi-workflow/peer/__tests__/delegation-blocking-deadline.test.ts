/**
 * SA4E-445 fix #9 — the BLOCKING delegation respects the ABSOLUTE DEADLINE.
 *
 * Measured bug: `delegation-blocking.ts` only checked `budgetExpired` BETWEEN
 * rounds. Inside ONE round the blocking parallel spawn ran `pLimit(concurrency)`
 * waves, every worker waiting up to `blockingSpawnTimeoutMs()` (10 min):
 * 8 scopes on a local LLM (concurrency 2) = 4 waves x 10 min = 40 min > the
 * 30-minute delegation budget. The budget NEVER fired inside a round.
 *
 * The fix: ONE absolute deadline (`startedAt + delegationBudgetMs()`) is
 * propagated into the blocking spawn:
 *   - the per-worker wait is capped to the deadline;
 *   - a worker whose slot starts AFTER the deadline is never spawned;
 *   - a worker whose wait expires AT the deadline stays ALIVE ('running') —
 *     a deadline expiry is never reported as a worker death.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  makeHarness, metaFor, flushTurn, TAB_A, TEST_WORKSPACE_ROOT,
} from '../../../__tests__/peer/helpers.js';
import { executeSpawnParallel } from '../tab-tools.js';
import { runRounds } from '../delegation-blocking.js';
import { getAgentRuns, resetAgentRuns } from '../agent-runs.js';
import { scopeOwner } from '../scope-ownership.js';
import type { PeerTabManager } from '../tab-types.js';

const BUDGET_ENV = 'SDLC_DELEGATION_BUDGET_MS';

const parse = (res: unknown): any =>
  JSON.parse((res as { content: Array<{ text: string }> }).content[0].text);

/** A fake tab manager that records every created worker tab. */
function makeTabManager(): { tabManager: PeerTabManager; createTab: ReturnType<typeof vi.fn> } {
  let n = 0;
  const createTab = vi.fn(async (opts: { role: string; title?: string; headless?: boolean; parentTabId?: string }) => ({
    tabId: `w-${++n}`, role: opts.role, title: opts.title,
    headless: opts.headless, parentTabId: opts.parentTabId,
  }));
  const tabManager = { createTab, closeTab: vi.fn(), notifyTabCreated: vi.fn() } as unknown as PeerTabManager;
  return { tabManager, createTab };
}

/** A prompt turn that NEVER settles — the worker keeps working forever. */
function neverAnswers(): { promptTurn: ReturnType<typeof vi.fn>; release: () => void } {
  const resolvers: Array<(v: { text: string }) => void> = [];
  const promptTurn = vi.fn(() => new Promise<{ text: string }>((resolve) => { resolvers.push(resolve); }));
  return { promptTurn, release: () => { for (const r of resolvers) r({ text: 'done' }); } };
}

beforeEach(() => {
  resetAgentRuns();
});

afterEach(() => {
  delete process.env[BUDGET_ENV];
  resetAgentRuns();
});

describe('fix #9 — the blocking spawn honours the absolute deadline', () => {
  it('never creates a tab when the deadline has already passed', async () => {
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A));
    const { tabManager, createTab } = makeTabManager();

    const body = parse(await executeSpawnParallel(
      TAB_A, h.bus,
      { workers: [{ role: 'qa-agent', task: 'review', scope: 'src/a' }] },
      tabManager, undefined,
      { deadlineAt: Date.now() - 1_000 },
    ));

    expect(createTab).not.toHaveBeenCalled();
    expect(body.results).toHaveLength(1);
    expect(body.results[0].status).toBe('skipped');
    expect(body.results[0].error).toContain('delegation budget');
    // The scope was NEVER claimed — nothing owns it (nothing to release).
    expect(scopeOwner('src/a')).toBeUndefined();
  });

  it('returns at the deadline (NOT after the 10-minute blocking timeout)', async () => {
    const never = neverAnswers();
    const h = makeHarness({ promptTurn: never.promptTurn });
    h.registry.register(TAB_A, metaFor(TAB_A));
    const { tabManager } = makeTabManager();

    const started = Date.now();
    const body = parse(await executeSpawnParallel(
      TAB_A, h.bus,
      { workers: [{ role: 'qa-agent', task: 'review' }], collectLate: false },
      tabManager, undefined,
      { deadlineAt: Date.now() + 150 },
    ));
    const elapsed = Date.now() - started;

    expect(elapsed).toBeLessThan(5_000);
    expect(elapsed).toBeGreaterThanOrEqual(100);
    expect(body.results[0].status).toBe('running');

    never.release();
    await flushTurn(6);
  });

  it('keeps the worker ALIVE when its wait expires at the deadline (never a death)', async () => {
    const never = neverAnswers();
    const h = makeHarness({ promptTurn: never.promptTurn });
    h.registry.register(TAB_A, metaFor(TAB_A));
    const { tabManager } = makeTabManager();

    const body = parse(await executeSpawnParallel(
      TAB_A, h.bus,
      { workers: [{ role: 'qa-agent', task: 'review', scope: 'src/b' }], collectLate: false },
      tabManager, undefined,
      { deadlineAt: Date.now() + 150 },
    ));

    expect(body.results[0].status).toBe('running');
    expect(body.results[0].error).toBeUndefined();
    // The run is STILL RUNNING (the child lives) and the death budget is untouched.
    expect(getAgentRuns().list()[0]?.state).toBe('running');
    expect(getAgentRuns().deathCount('src/b')).toBe(0);

    never.release();
    await flushTurn(6);
  });

  it('skips the QUEUED workers once the deadline passes (the queue never waits again)', async () => {
    const never = neverAnswers();
    // A local LLM caps the concurrency at 2 → 2 workers run, 2 wait in the queue.
    const h = makeHarness({ promptTurn: never.promptTurn });
    h.registry.register(TAB_A, metaFor(TAB_A, { providerId: 'lmstudio', configuredModelId: 'qwen-text' }));
    const { tabManager, createTab } = makeTabManager();

    const workers = [0, 1, 2, 3].map((i) => ({ role: 'qa-agent', task: `review ${i}`, scope: `src/${i}` }));
    const started = Date.now();
    const body = parse(await executeSpawnParallel(
      TAB_A, h.bus, { workers, collectLate: false },
      tabManager, undefined,
      { deadlineAt: Date.now() + 250 },
    ));
    const elapsed = Date.now() - started;

    expect(elapsed).toBeLessThan(5_000);
    // Only the two workers that got a slot before the deadline created a tab.
    expect(createTab).toHaveBeenCalledTimes(2);
    const statuses = body.results.map((r: { status: string }) => r.status);
    expect(statuses).toEqual(['running', 'running', 'skipped', 'skipped']);
    expect(body.results[2].error).toContain('delegation budget');
    expect(body.results[3].error).toContain('delegation budget');

    never.release();
    await flushTurn(6);
  });
});

describe('fix #9 — the blocking DELEGATION computes ONE deadline and propagates it', () => {
  it('returns at the delegation budget instead of 10 minutes later', async () => {
    process.env[BUDGET_ENV] = '250';
    const never = neverAnswers();
    const h = makeHarness({ promptTurn: never.promptTurn });
    h.registry.register(TAB_A, metaFor(TAB_A));
    const { tabManager, createTab } = makeTabManager();

    const started = Date.now();
    const out = await runRounds(
      {
        callerTabId: TAB_A, bus: h.bus, tabManager,
        workspaceRoot: TEST_WORKSPACE_ROOT, effectiveScopes: ['src/a'],
      },
      'review the project',
      ['dev-agent'],
      [{ role: 'dev-agent', scope: 'src/a' }],
      'PLAN',
    );
    const elapsed = Date.now() - started;

    expect(elapsed).toBeLessThan(5_000);
    expect(createTab).toHaveBeenCalledTimes(1);
    expect(out.summary).toContain('STILL RUNNING');

    never.release();
    await flushTurn(6);
  });
});
