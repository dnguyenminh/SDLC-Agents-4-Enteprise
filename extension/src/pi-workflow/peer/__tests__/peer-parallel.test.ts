/**
 * SA4E-445 — parallel peer spawning (`peer_spawn_parallel`).
 *
 * Covered against the REAL peer bus (no network, no model calls):
 *  - the async summary: one consolidated message, failures surfaced honestly,
 *  - the headless fan-out: one result per worker + the workers' own reports,
 *  - 100% cleanup of a headless worker (RAM + disk) while its evidence is
 *    handed over to the coordinator.
 * Input validation + the bounded concurrency/delegation budget live in
 * `peer-parallel.limits.test.ts`; the fixtures live in
 * `peer-parallel.helpers.ts` (size gate).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { makeHarness, metaFor, TAB_A } from '../../../__tests__/peer/helpers.js';
import { setWorkerFindingsKb } from '../worker-findings-kb-port.js';
import {
  asyncSummary,
  expectFailedSummary,
  expectFindingRow,
  expectGoodWorkerSummary,
  expectOwnReports,
  expectWorkerPurged,
  evidenceHarness,
  fanoutHarness,
  HEADLESS_FANOUT,
  makeKb,
  overflowHarness,
  parse,
  spawnParallel,
} from './peer-parallel.helpers.js';

afterEach(() => setWorkerFindingsKb(undefined));

describe('Async mode (async: true) — summary correctness', () => {

  it('validates role/task with PEER_010 even when async: true', async () => {
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A));
    const body = parse(await spawnParallel(h, 'call-async-v', [{ role: '   ', task: 'Valid task' }], { async: true }));
    expect(body.error?.code).toBe('PEER_010');
    expect(body.error?.message).toContain('non-empty role and task');
  });

  // SA4E-445 regression: awaitTerminal resolves fulfilled even for FAILED
  // tasks — the async summary used to count them as empty "succeeded".
  it('failed workers appear as "FAILED — reason", not empty succeeded lines', async () => {
    const seen: string[] = [];
    setWorkerFindingsKb(makeKb());
    const h = overflowHarness(seen);
    h.registry.register(TAB_A, metaFor(TAB_A));

    const summary = await asyncSummary(h, seen);
    expectFailedSummary(summary);
    expectGoodWorkerSummary(summary);
  });
});

describe('Headless fan-out (blocking)', () => {

  it('runs every headless worker and returns its own report unchanged', async () => {
    const h = fanoutHarness();
    h.registry.register(TAB_A, metaFor(TAB_A));

    const body = parse(await spawnParallel(h, 'call-fanout', HEADLESS_FANOUT));
    expect(body.results).toHaveLength(3);
    expect(body.results.every((r: { status: string }) => r.status === 'fulfilled')).toBe(true);
    expectOwnReports(body.results);
    expect(body.summary).toContain('3/3 workers succeeded');
    // One turn per worker — a worker that really worked gets NO continuation.
    expect(h.promptTurn).toHaveBeenCalledTimes(3);
  });
});

describe('Headless Worker 100% Cleanup (RAM & Disk Purge)', () => {

  it('stores the worker reply in the KB (WORKER_FINDING), not in the coordinator evidence, and purges the worker', async () => {
    const kb = makeKb();
    setWorkerFindingsKb(kb);
    const h = evidenceHarness();
    h.registry.register(TAB_A, metaFor(TAB_A));

    const body = parse(await spawnParallel(h, 'call-evidence', [
      { role: 'dev-agent', task: 'Find the defect', title: 'Defect Finder', headless: true },
    ]));
    expect(body.results).toHaveLength(1);
    expectWorkerPurged(body.results[0].workerId, h);
    // SA4E-445 Z5 (claim-check): the session now holds TWO KB entries — the
    // OUTBOUND task brief (WORKER_TASK) and the worker's REPLY
    // (WORKER_FINDING). The reply is the one that must land in the findings
    // KB — the brief is an internal artefact of the delegation round.
    expectFindingRow(kb, body.results[0].workerId);
  });
});
