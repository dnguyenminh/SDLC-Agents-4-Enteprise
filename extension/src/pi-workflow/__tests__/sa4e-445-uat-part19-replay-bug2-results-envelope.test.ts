/**
 * SA4E-445 PHẦN 19 — REPLAY of BUG 2 (1 worker rejected ⇒ TOÀN BỘ results mất).
 *
 * THE MEASURED DEFECT (3 nested layers):
 *   1. `peer_spawn_parallel` PARSED `joinStrategy` but NEVER used it — the
 *      blocking branch ALWAYS called `joinAllResult(results)`. One rejected
 *      worker therefore turned the whole round into the PEER_003 envelope;
 *   2. `textResult()` wraps the payload in `{ content, details }`, so the
 *      'all' envelope carries the results at `details.error.details.results`
 *      (NOT at `details.results`);
 *   3. `spawnRound` read ONLY `details.results` ⇒ it ALWAYS got `[]` ⇒ every
 *      scope was classified 'dead' ("DEAD (attempt 1): no result") although the
 *      workers had really stopped well (the measured round: 8/8 scopes dead,
 *      7/8 workers had stopped well).
 *
 * THE FIX (this file pins it): the join strategy is HONOURED (ONLY 'all' joins
 * strictly; the default 'allSettled' keeps the results of the live workers)
 * AND the delegation reads the results DEFENSIVELY (both envelope shapes).
 *
 * The fixtures are hermetic (a temp folder under the test folder — NOT cwd) —
 * the assertions NEVER depend on the real files of the repository.
 */
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

const { runtimeMocks } = vi.hoisted(() => ({ runtimeMocks: { spawn: vi.fn() } }));

/**
 * The delegation imports `executeSpawnParallel` from the `tab-tools.js`
 * FACADE — the mock replaces ONLY that function (every other export of the
 * facade stays REAL, so the real spawn path is untouched).
 */
vi.mock('../peer/tab-tools.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../peer/tab-tools.js')>();
  return { ...actual, executeSpawnParallel: (...args: unknown[]) => runtimeMocks.spawn(...args) };
});

import { makeHarness, metaFor, TAB_A } from '../../__tests__/peer/helpers.js';
import { executeSpawnParallel } from '../peer/spawn-parallel.js';
import { spawnRound } from '../peer/delegation-spawn.js';
import { classifyWorkerResult } from '../peer/delegation-next-spec.js';
import { resetAgentRuns } from '../peer/agent-runs.js';
import type { PeerBus } from '../peer/bus.js';
import type { PeerTabManager } from '../peer/tab-types.js';
import type { WorkerSpec } from '../peer/delegation-types.js';

/** The hermetic workspace of the spawns (under the test folder — NOT cwd). */
const WS = path.resolve(__dirname, '.tmp-laneE-bug2-results');

/** The three workers of the round (ONE of them dies). */
const WORKERS = [
  { role: 'qa-agent', task: 'review the api layer', scope: 'src/api' },
  { role: 'dev-agent', task: 'review the ui layer', scope: 'src/ui' },
  { role: 'sa-agent', task: 'review the db layer', scope: 'src/db' },
];

/** The role whose tab CRASHES (that worker ends up 'rejected'). */
const CRASH_ROLE = 'dev-agent';

/**
 * The worker specs of ONE delegation round — ONE per RESULTS entry. SA4E-454
 * P0: `spawnRound` now keeps `results[i]` 1-1 with `specs[i]` (the old
 * push-order ignored the spec count), so the fixture must be self-consistent.
 */
const SPECS: WorkerSpec[] = [
  { role: 'qa-agent', title: 'qa-agent', task: 'review src/api', scope: 'src/api' },
  { role: 'dev-agent', title: 'dev-agent', task: 'review src/ui', scope: 'src/ui' },
  { role: 'sa-agent', title: 'sa-agent', task: 'review src/db', scope: 'src/db' },
];

/** The three worker results (ONE died) — the payload of a spawn envelope. */
const RESULTS = [
  { workerId: 'w-1', role: 'qa-agent', title: 'qa-agent', status: 'fulfilled', output: 'bug at src/api.ts:1', evidenceIds: [] },
  { workerId: 'w-2', role: 'dev-agent', title: 'dev-agent', status: 'rejected', output: '', error: 'the worker crashed', evidenceIds: [] },
  { workerId: 'w-3', role: 'sa-agent', title: 'sa-agent', status: 'fulfilled', output: 'bug at src/db.ts:2', evidenceIds: [] },
];

/** The PEER_003 envelope of the 'all' join strategy (the results live INSIDE). */
function errorEnvelope(results: unknown[]): unknown {
  const error = { code: 'PEER_003', message: "Join strategy 'all' failed: 1 worker(s) failed", details: { results } };
  return { content: [{ type: 'text', text: JSON.stringify({ error }) }], details: { error } };
}

/** The NORMAL envelope of the 'allSettled' join strategy. */
function okEnvelope(results: unknown[]): unknown {
  const body = { summary: 'Parallel execution completed: 2/3 workers succeeded (1 failed).', results };
  return { content: [{ type: 'text', text: JSON.stringify(body) }], details: body };
}

/** A tab manager whose createTab CRASHES for one role (that worker dies). */
function makeTabManager(crashRole?: string): PeerTabManager {
  let n = 0;
  const createTab = vi.fn(async (o: { role: string; title?: string; headless?: boolean; parentTabId?: string }) => {
    if (o.role === crashRole) throw new Error('the worker tab could not be created');
    n += 1;
    return { tabId: `w-${n}`, role: o.role, title: o.title, headless: o.headless, parentTabId: o.parentTabId };
  });
  return { createTab, closeTab: vi.fn(), notifyTabCreated: vi.fn() } as unknown as PeerTabManager;
}

/** Run ONE blocking parallel spawn (the REAL one) and return its raw envelope. */
async function runSpawn(params: Record<string, unknown>, crashRole?: string): Promise<any> {
  const h = makeHarness();
  h.registry.register(TAB_A, metaFor(TAB_A, { workspaceRoot: WS }));
  return await executeSpawnParallel(TAB_A, h.bus, params, makeTabManager(crashRole), undefined, {});
}

/** Run ONE delegation round (the spawn inside it is MOCKED). */
async function runRound(): Promise<any[]> {
  return await spawnRound(TAB_A, {} as unknown as PeerBus, SPECS, 'blocking', {} as unknown as PeerTabManager, 1);
}

/** The results whose status is 'rejected'. */
function rejectedOf(results: Array<{ status: string }>): Array<{ status: string; error?: string }> {
  return results.filter((r) => r.status === 'rejected');
}

beforeEach(() => {
  resetAgentRuns();
  runtimeMocks.spawn.mockReset();
  fs.rmSync(WS, { recursive: true, force: true });
  fs.mkdirSync(WS, { recursive: true });
});

afterAll(() => {
  fs.rmSync(WS, { recursive: true, force: true });
});

describe('SA4E-445 BUG 2 — the parallel spawn HONOURS the join strategy', () => {
  it('AC 1: "allSettled" keeps the results of the LIVE workers (NOT an error envelope)', async () => {
    const details = (await runSpawn({ workers: WORKERS, joinStrategy: 'allSettled' }, CRASH_ROLE)).details;
    expect(details.error).toBeUndefined();
    expect(details.results).toHaveLength(3);
    const dead = rejectedOf(details.results);
    expect(dead).toHaveLength(1);
    expect(dead[0].error).toBeTruthy();
    expect(details.summary).toContain('2/3');
  });

  it('AC 2: "all" keeps the PEER_003 envelope (the results travel INSIDE it)', async () => {
    const details = (await runSpawn({ workers: WORKERS, joinStrategy: 'all' }, CRASH_ROLE)).details;
    expect(details.error.code).toBe('PEER_003');
    expect(details.error.details.results).toHaveLength(3);
    expect(details.results).toBeUndefined();
  });

  it('AC 5: REGRESSION — every fulfilled worker keeps the OLD summary shape', async () => {
    const details = (await runSpawn({ workers: WORKERS, joinStrategy: 'allSettled' })).details;
    expect(details.results).toHaveLength(3);
    expect(details.results.every((r: { status: string }) => r.status === 'fulfilled')).toBe(true);
    expect(details.summary).toContain('Parallel execution completed: 3/3 workers succeeded');
  });

  it('AC 6: REGRESSION — an undefined joinStrategy defaults to "allSettled"', async () => {
    const details = (await runSpawn({ workers: WORKERS }, CRASH_ROLE)).details;
    expect(details.error).toBeUndefined();
    expect(details.results).toHaveLength(3);
    expect(rejectedOf(details.results)).toHaveLength(1);
  });
});

describe('SA4E-445 BUG 2 — the delegation reads the results of BOTH envelope shapes', () => {
  it('AC 3: the PEER_003 envelope does NOT erase the results of the live workers', async () => {
    runtimeMocks.spawn.mockResolvedValue(errorEnvelope(RESULTS));
    const out = await runRound();
    expect(out).toHaveLength(3);
    expect(classifyWorkerResult(out[0])).toBe('ok');
    expect(classifyWorkerResult(out[1])).toBe('dead');
  });

  it('AC 4: the normal envelope keeps the results exactly as they are', async () => {
    runtimeMocks.spawn.mockResolvedValue(okEnvelope(RESULTS));
    const out = await runRound();
    expect(out).toEqual(RESULTS);
  });

  it('AC 3b: a REAL "all" envelope (one dead worker) still yields the live results', async () => {
    runtimeMocks.spawn.mockResolvedValue(await runSpawn({ workers: WORKERS, joinStrategy: 'all' }, CRASH_ROLE));
    const out = await runRound();
    expect(out).toHaveLength(3);
    expect(classifyWorkerResult(out[0])).toBe('ok');
  });
});
