/**
 * SA4E-445 fix #7 — the round-advance policy (the duplication root cause).
 *
 * UAT 2026-11-27: the round-advance treated a STILL-RUNNING worker as a
 * failure (`res.status !== 'fulfilled'`) and re-spawned the same scope every
 * 10 minutes → 10 workers, 1714 tool calls, 3h51′, 0 confirmed bug.
 *
 * The policy under test:
 *   running  → NEVER re-spawned (the child is alive);
 *   skipped  → NEVER re-spawned (the scope is owned elsewhere);
 *   rejected → the agent DIED → recreated ONCE (death budget);
 *   fulfilled + findings → a verifier;
 *   fulfilled + no findings → one narrowed retry.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  classifyWorkerResult,
  nextRoundSpecs,
  gapRound,
  type DelegationRound,
  type WorkerSpec,
} from '../delegation-rounds.js';
import { AgentRunRegistry, type AgentRun } from '../agent-runs.js';
import type { ParallelWorkerResult } from '../types.js';

/** A reviewer spec for one scope. */
function spec(scope = 'e2e/src'): WorkerSpec {
  return {
    role: 'qa-agent',
    title: `qa-agent → ${scope}`,
    task: `review ONLY "${scope}"`,
    scope,
    attempt: 1,
  };
}

/** A worker result with the given status. */
function result(status: ParallelWorkerResult['status'], over: Partial<ParallelWorkerResult> = {}): ParallelWorkerResult {
  return {
    workerId: 'tab-w',
    role: 'qa-agent',
    title: 'qa-agent → e2e/src',
    status,
    output: '',
    evidenceIds: [],
    ...over,
  };
}

/** A round with one spec and one result. */
function round(res: ParallelWorkerResult, roundNo = 1, s = spec()): DelegationRound {
  return { round: roundNo, specs: [s], results: [res] };
}

/** A live run owning a scope (the registry records the death streak). */
function openRun(registry: AgentRunRegistry, scope: string, runId: string): AgentRun {
  return registry.open({
    runId,
    tabId: 'tab-w',
    parentTabId: 'tab-parent',
    role: 'qa-agent',
    scope,
    title: `qa-agent → ${scope}`,
    round: 1,
    attempt: 1,
    state: 'running',
    startedAt: new Date().toISOString(),
    filesCovered: [],
  });
}

describe('fix #7 — a LIVE worker is never re-spawned', () => {
  let registry: AgentRunRegistry;

  beforeEach(() => {
    registry = new AgentRunRegistry();
  });

  it('classifies the four outcomes', () => {
    expect(classifyWorkerResult(result('fulfilled'))).toBe('ok');
    expect(classifyWorkerResult(result('running'))).toBe('running');
    expect(classifyWorkerResult(result('rejected'))).toBe('dead');
    expect(classifyWorkerResult(result('skipped'))).toBe('skipped');
    expect(classifyWorkerResult(undefined)).toBe('dead');
  });

  it('does NOT re-spawn a scope whose worker is still running', () => {
    const r = round(result('running', { taskId: 't-1' }));
    expect(nextRoundSpecs(r, { registry })).toHaveLength(0);
  });

  it('does NOT re-spawn a scope owned by another live agent', () => {
    const r = round(result('skipped', { error: 'DUPLICATE_SCOPE — scope "e2e/src" is already owned' }));
    expect(nextRoundSpecs(r, { registry })).toHaveLength(0);
  });
});

describe('fix #7 — a dead agent is recreated ONCE, then the scope is abandoned', () => {
  let registry: AgentRunRegistry;

  beforeEach(() => {
    registry = new AgentRunRegistry();
  });

  it('RECALLS a dead agent whose tab is still alive (SA4E-454, reuse context)', () => {
    openRun(registry, 'e2e/src', 'r1'); // tabId 'tab-w'
    registry.markDead('r1', 'rejected', 'worker failed');
    const specs = nextRoundSpecs(round(result('rejected', { error: 'worker failed' })), { registry });
    expect(specs).toHaveLength(1);
    expect(specs[0]!.recallTabId).toBe('tab-w'); // reuse the live tab, no new spawn
    expect(specs[0]!.attempt).toBe(2);
    expect(specs[0]!.scope).toBe('e2e/src');
  });

  it('falls back to RECREATE when the dead worker tab is gone (no run for it)', () => {
    openRun(registry, 'e2e/src', 'r1'); // a run exists for 'tab-w'…
    registry.markDead('r1', 'rejected', 'worker failed');
    // …but the result names a tab that was already purged → not recallable.
    const specs = nextRoundSpecs(round(result('rejected', { workerId: 'tab-gone', error: 'worker failed' })), { registry });
    expect(specs).toHaveLength(1);
    expect(specs[0]!.recallTabId).toBeUndefined(); // fresh tab
    expect(specs[0]!.attempt).toBe(2);
    expect(specs[0]!.title).toContain('(recreate)');
  });

  it('does NOT recall a CANCELLED run (the user closed the tab) → recreate', () => {
    openRun(registry, 'e2e/src', 'r1');
    registry.markDead('r1', 'cancelled', 'user closed the tab');
    registry.update('r1', { state: 'cancelled' });
    const specs = nextRoundSpecs(round(result('rejected', { error: 'user closed the tab' })), { registry });
    expect(specs).toHaveLength(1);
    expect(specs[0]!.recallTabId).toBeUndefined();
    expect(specs[0]!.title).toContain('(recreate)');
  });

  it('respects the death budget across RECALLS (no unbounded loop)', () => {
    openRun(registry, 'e2e/src', 'r1');
    registry.markDead('r1', 'rejected', 'transient 429');
    openRun(registry, 'e2e/src', 'r2');
    registry.markDead('r2', 'rejected', 'transient 429 again');
    const specs = nextRoundSpecs(round(result('rejected', { error: 'transient 429 again' })), { registry });
    expect(specs).toHaveLength(1);
    expect(specs[0]!.recallTabId).toBe('tab-w');
  });

  it('abandons the scope after the second death (no third spawn)', () => {
    openRun(registry, 'e2e/src', 'r1');
    registry.markDead('r1', 'rejected', 'worker failed');
    openRun(registry, 'e2e/src', 'r2');
    registry.markDead('r2', 'rejected', 'worker failed again');
    const specs = nextRoundSpecs(round(result('rejected', { error: 'worker failed again' })), { registry });
    expect(specs).toHaveLength(0);
  });

  it('lists the files the dead attempt already covered in the RECREATE brief', () => {
    openRun(registry, 'e2e/src', 'r1');
    registry.recordFiles('r1', ['e2e/src/cast.test.ts']);
    registry.markDead('r1', 'rejected', 'worker failed');
    // tab-gone → not recallable → the recreate brief carries the covered files.
    const specs = nextRoundSpecs(round(result('rejected', { workerId: 'tab-gone', error: 'worker failed' })), { registry });
    expect(specs[0]!.task).toContain('e2e/src/cast.test.ts');
    // Q4: neutral wording (no "do NOT re-read") + includes line ranges when available
    expect(specs[0]!.task).toContain('PREVIOUSLY READ — re-read only lines/files needed to verify a defect');
    expect(specs[0]!.task).not.toContain('do NOT re-read');
  });
});

describe('fix #7 — fulfilled workers keep their verification flow', () => {
  it('a reviewer with findings gets a VERIFIER (not a retry)', () => {
    const r = round(result('fulfilled', { output: '`e2e/src/cast.test.ts:10` — assertion cannot fail\nFINDINGS: 1' }));
    const specs = nextRoundSpecs(r);
    expect(specs).toHaveLength(1);
    expect(specs[0]!.verifier).toBe(true);
    expect(specs[0]!.title).toContain('(verify)');
    expect(specs[0]!.scope).toBe('e2e/src (verify)');
  });

  it('a reviewer WITHOUT findings gets ONE narrowed retry in round 1', () => {
    const r = round(result('fulfilled', { output: 'nothing to report\nFINDINGS: 0' }));
    const specs = nextRoundSpecs(r);
    expect(specs).toHaveLength(1);
    expect(specs[0]!.verifier).toBeUndefined();
    expect(specs[0]!.title).toContain('(retry)');
  });

  it('no retry in round 2 for an empty reviewer', () => {
    const r = round(result('fulfilled', { output: 'nothing to report\nFINDINGS: 0' }), 2);
    expect(nextRoundSpecs(r)).toHaveLength(0);
  });
});

describe('fix #7 — a budget-exhausted round is reported as GAP', () => {
  it('marks every unspawned scope as skipped with the reason', () => {
    const r = gapRound(3, [spec('backend/src')], 'delegation budget exhausted');
    expect(r.results).toHaveLength(1);
    expect(r.results[0]!.status).toBe('skipped');
    expect(r.results[0]!.error).toContain('GAP');
  });
});
