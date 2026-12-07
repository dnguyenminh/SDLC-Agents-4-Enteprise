/**
 * SA4E-445 fix #7 — exclusive scope ownership + death budget.
 *
 * Rule 1: a scope has AT MOST ONE live owner (no duplicated work).
 * Rule 2: a dead agent is recreated ONCE — continuous death is not accepted.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { AgentRunRegistry, type AgentRun } from '../agent-runs.js';
import {
  claimScope,
  mayRecreate,
  MAX_CONSECUTIVE_DEATHS_PER_SCOPE,
  scopeOwner,
} from '../scope-ownership.js';

/** Build a live run owning a scope. */
function liveRun(scope: string, runId: string, tabId = 'tab-x'): AgentRun {
  return {
    runId,
    tabId,
    parentTabId: 'tab-parent',
    role: 'qa-agent',
    scope,
    title: `qa-agent → ${scope}`,
    round: 1,
    attempt: 1,
    state: 'running',
    startedAt: new Date().toISOString(),
    filesCovered: [],
  };
}

describe('scope ownership — one live owner per scope', () => {
  let registry: AgentRunRegistry;

  beforeEach(() => {
    registry = new AgentRunRegistry();
  });

  it('grants the claim when the scope is free', () => {
    const claim = claimScope(registry, { scope: 'e2e/src', runId: 'r1', parentTabId: 'p' });
    expect(claim.ok).toBe(true);
  });

  it('refuses a second claim on a LIVE scope', () => {
    registry.open(liveRun('e2e/src', 'r1', 'tab-w1'));
    const claim = claimScope(registry, { scope: 'e2e/src', runId: 'r2', parentTabId: 'p' });
    expect(claim.ok).toBe(false);
    if (!claim.ok) {
      expect(claim.reason).toContain('DUPLICATE_SCOPE');
      expect(claim.owner.tabId).toBe('tab-w1');
    }
  });

  it('refuses a claim for the same scope written differently', () => {
    registry.open(liveRun('e2e/src', 'r1'));
    expect(claimScope(registry, { scope: 'E2E/SRC/', runId: 'r2', parentTabId: 'p' }).ok).toBe(false);
  });

  it('grants the claim again once the owner is terminal', () => {
    registry.open(liveRun('e2e/src', 'r1'));
    registry.markFinished('r1');
    expect(claimScope(registry, { scope: 'e2e/src', runId: 'r2', parentTabId: 'p' }).ok).toBe(true);
  });

  it('the owner itself may re-claim its own scope', () => {
    registry.open(liveRun('e2e/src', 'r1'));
    expect(claimScope(registry, { scope: 'e2e/src', runId: 'r1', parentTabId: 'p' }).ok).toBe(true);
  });

  it('exposes the live owner of a scope', () => {
    registry.open(liveRun('backend/src', 'r1', 'tab-sec'));
    expect(scopeOwner('backend/src', registry)?.tabId).toBe('tab-sec');
  });
});

describe('death budget — a dead agent is recreated ONCE', () => {
  let registry: AgentRunRegistry;

  beforeEach(() => {
    registry = new AgentRunRegistry();
  });

  it('allows the first recreate', () => {
    registry.open(liveRun('e2e/src', 'r1'));
    registry.markDead('r1', 'rejected', 'boom');
    expect(mayRecreate(registry, 'e2e/src')).toBe(true);
  });

  it('refuses the second recreate (the scope is abandoned)', () => {
    registry.open(liveRun('e2e/src', 'r1'));
    registry.markDead('r1', 'rejected', 'boom');
    registry.open(liveRun('e2e/src', 'r2'));
    registry.markDead('r2', 'rejected', 'boom again');
    expect(mayRecreate(registry, 'e2e/src')).toBe(false);
    expect(MAX_CONSECUTIVE_DEATHS_PER_SCOPE).toBe(2);
  });

  it('counts deaths per scope, not globally', () => {
    registry.open(liveRun('e2e/src', 'r1'));
    registry.markDead('r1', 'rejected', 'boom');
    expect(mayRecreate(registry, 'backend/src')).toBe(true);
  });
});
