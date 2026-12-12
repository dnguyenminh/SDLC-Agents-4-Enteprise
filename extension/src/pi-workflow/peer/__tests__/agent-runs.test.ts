/**
 * SA4E-445 fix #7 — the shared, queryable agent-run registry.
 *
 * UAT 2026-11-27: the coordinator could not tell whether a scope was already
 * being reviewed. This registry is the state that makes the question
 * answerable (and is the source of truth for exclusive scope ownership).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  AgentRunRegistry,
  deathKindOf,
  normalizeScopeKey,
  resetAgentRuns,
  getAgentRuns,
  type AgentRun,
} from '../agent-runs.js';

/** Build a run for the registry. */
function makeRun(over: Partial<AgentRun> = {}): AgentRun {
  return {
    runId: 'run-1',
    tabId: 'tab-1',
    parentTabId: 'tab-parent',
    role: 'qa-agent',
    scope: 'e2e/src',
    title: 'qa-agent → e2e/src',
    round: 1,
    attempt: 1,
    state: 'running',
    startedAt: new Date().toISOString(),
    filesCovered: [],
    ...over,
  };
}

describe('AgentRunRegistry — the queryable agent state', () => {
  let registry: AgentRunRegistry;

  beforeEach(() => {
    registry = new AgentRunRegistry();
  });

  it('normalises a scope into an ownership key', () => {
    expect(normalizeScopeKey('  backend/src/  ')).toBe('backend/src');
    expect(normalizeScopeKey('E2E/SRC')).toBe('e2e/src');
    expect(normalizeScopeKey('')).toBe('');
  });

  it('opens a run and exposes it through list()', () => {
    registry.open(makeRun());
    const rows = registry.list({ parentTabId: 'tab-parent' });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.scope).toBe('e2e/src');
    expect(rows[0]!.state).toBe('running');
  });

  it('returns a live owner only for a live run', () => {
    registry.open(makeRun({ runId: 'r1' }));
    expect(registry.liveRunForScope('e2e/src')?.runId).toBe('r1');
    registry.markFinished('r1');
    expect(registry.liveRunForScope('e2e/src')).toBeUndefined();
  });

  it('a finished run frees its scope for the next owner', () => {
    registry.open(makeRun({ runId: 'r1' }));
    registry.markFinished('r1');
    registry.open(makeRun({ runId: 'r2', state: 'spawning' }));
    expect(registry.liveRunForScope('e2e/src')?.runId).toBe('r2');
  });

  it('counts consecutive deaths per scope', () => {
    registry.open(makeRun({ runId: 'r1' }));
    registry.markDead('r1', 'rejected', 'boom');
    expect(registry.deathCount('e2e/src')).toBe(1);
    registry.open(makeRun({ runId: 'r2' }));
    registry.markDead('r2', 'context-overflow', 'overflow');
    expect(registry.deathCount('e2e/src')).toBe(2);
  });

  it('counts ONE death when the same run is marked dead twice (idempotent)', () => {
    registry.open(makeRun({ runId: 'r1' }));
    registry.markDead('r1', 'crashed', 'WORKER_TIMEOUT: no progress');
    const first = registry.get('r1');
    // The watchdog marks the run dead at the cut; the caller marks it dead
    // again when the rejected turn settles. The second call must NOT burn a
    // second death of the scope (it blocked the one legitimate retry).
    registry.markDead('r1', 'rejected', 'WORKER_TIMEOUT: no progress');
    expect(registry.deathCount('e2e/src')).toBe(1);
    expect(registry.get('r1')?.deathKind).toBe('crashed');
    expect(registry.get('r1')?.endedAt).toBe(first?.endedAt);
  });

  it('resets the death budget after a successful cover (consecutive, not total)', () => {
    registry.open(makeRun({ runId: 'r1' }));
    registry.markDead('r1', 'rejected', 'boom');
    expect(registry.deathCount('e2e/src')).toBe(1);
    registry.open(makeRun({ runId: 'r2' }));
    registry.markFinished('r2');
    expect(registry.deathCount('e2e/src')).toBe(0);
  });

  it('tracks the files a scope already covered', () => {
    registry.open(makeRun({ runId: 'r1' }));
    registry.recordFiles('r1', ['a.ts', 'b.ts']);
    registry.recordFiles('r1', ['b.ts', 'c.ts']);
    expect(registry.filesForScope('e2e/src').sort()).toEqual(['a.ts', 'b.ts', 'c.ts']);
  });

  it('classifies the death kind from the raw error', () => {
    expect(deathKindOf('CONTEXT_OVERFLOW — exceed_context_size_error: 26079 > 16384')).toBe('context-overflow');
    expect(deathKindOf('Peer task rejected by context governance')).toBe('rejected');
    expect(deathKindOf('worker cancelled by the user')).toBe('cancelled');
    expect(deathKindOf(undefined)).toBe('rejected');
  });

  it('exposes a process-wide singleton that tests can reset', () => {
    resetAgentRuns();
    const first = getAgentRuns();
    expect(getAgentRuns()).toBe(first);
    first.open(makeRun());
    expect(getAgentRuns().list()).toHaveLength(1);
    resetAgentRuns();
    expect(getAgentRuns().list()).toHaveLength(0);
  });
});
