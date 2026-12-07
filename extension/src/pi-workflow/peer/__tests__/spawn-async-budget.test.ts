/**
 * SA4E-445 fix #7 — the ASYNC spawn path has a wall-clock budget too.
 *
 * The async branch is the DEFAULT mode, but it used to wait forever
 * (`NO_TIMEOUT`). Two consequences, both observed in UAT 2026-11-27:
 *   1. the delegation never ended — "hàng giờ không xong";
 *   2. when a timeout DID fire, the live worker was reported as FAILED/DEAD,
 *      so the parent recreated the SAME scope while the original was alive.
 *
 * The correct behaviour: the wait is capped by the delegation budget; a worker
 * that outlives it is STILL RUNNING (not dead), its tab stays alive, its scope
 * stays owned and its result is collected in the background.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { makeHarness, metaFor, TAB_A } from '../../../__tests__/peer/helpers.js';
import { buildPeerSpawnParallelTool } from '../tab-tools.js';
import { getAgentRuns, resetAgentRuns } from '../agent-runs.js';

const ENV = 'SDLC_DELEGATION_BUDGET_MS';
const parse = (res: unknown): any =>
  JSON.parse((res as { content: Array<{ text: string }> }).content[0].text);

/** Sleep helper (the worker stays alive while the budget expires). */
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

afterEach(() => {
  delete process.env[ENV];
  resetAgentRuns();
});

describe('fix #7 — the async wait is bounded by the delegation budget', () => {
  it('reports an over-budget worker as STILL RUNNING (never as failed)', async () => {
    process.env[ENV] = '1';
    const seen: string[] = [];
    const h = makeHarness({
      promptTurn: vi.fn(async (text: string) => {
        seen.push(text);
        if (text.includes('slow review')) {
          await sleep(250);
          return { text: 'review done' };
        }
        return { text: 'ack' };
      }),
    });
    h.registry.register(TAB_A, metaFor(TAB_A));

    await buildPeerSpawnParallelTool(TAB_A, h.bus).execute('c1', {
      async: true,
      workers: [{ role: 'qa-agent', task: 'slow review of e2e/src', title: 'qa → e2e/src', scope: 'e2e/src' }],
    });

    await vi.waitFor(() => {
      expect(seen.some((t) => t.includes('[Workers finished]'))).toBe(true);
    }, { timeout: 3000, interval: 20 });

    const summary = seen.find((t) => t.includes('[Workers finished]'))!;
    expect(summary).toContain('STILL RUNNING');
    expect(summary).not.toContain('FAILED —');
    // The scope is STILL owned by the live worker — the parent must NOT
    // recreate the same scope (that was the duplication bug).
    const runs = getAgentRuns().list({ parentTabId: TAB_A });
    expect(runs).toHaveLength(1);
    expect(runs[0]!.state).toBe('running');
  });

  it('keeps the tab of an over-budget worker open (closing it would kill the work)', async () => {
    process.env[ENV] = '1';
    const seen: string[] = [];
    const h = makeHarness({
      promptTurn: vi.fn(async (text: string) => {
        seen.push(text);
        await sleep(250);
        return { text: 'review done' };
      }),
    });
    h.registry.register(TAB_A, metaFor(TAB_A));

    await buildPeerSpawnParallelTool(TAB_A, h.bus).execute('c1', {
      async: true,
      workers: [{ role: 'qa-agent', task: 'slow review of e2e/src', title: 'qa → e2e/src', scope: 'e2e/src' }],
    });
    await vi.waitFor(() => {
      expect(seen.some((t) => t.includes('[Workers finished]'))).toBe(true);
    }, { timeout: 3000, interval: 20 });

    // The worker tab is still registered (it was not released) — the late
    // collector closes it when the reply finally lands.
    expect(h.registry.ids()).toContain(TAB_A);
    expect(h.registry.childrenOf(TAB_A).length).toBeGreaterThan(0);
    expect(h.evictCalls).toHaveLength(0);
  });
});
