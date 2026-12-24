/**
 * SA4E-445 fix #7 — the delegation wall-clock budget.
 *
 * "Review one project with dozens of agents for hours" is not acceptable: the
 * delegation MUST have a hard ceiling, and the unfinished scopes must be
 * reported as GAP instead of spawning another agent.
 */
import { describe, it, expect, afterEach } from 'vitest';
import {
  DELEGATION_TOTAL_BUDGET_MS,
  budgetExpired,
  delegationBudgetMs,
  remainingBudgetMs,
  workerBudgetLines,
} from '../delegation-budget.js';

const ENV = 'SDLC_DELEGATION_BUDGET_MS';

afterEach(() => {
  delete process.env[ENV];
});

describe('delegation budget — the wall-clock ceiling', () => {
  it('has NO_TIMEOUT (0) as the unlimited default (SA4E-454)', () => {
    expect(DELEGATION_TOTAL_BUDGET_MS).toBe(0);
    expect(delegationBudgetMs()).toBe(0);
    expect(budgetExpired(Date.now() - 10_000_000)).toBe(false);
    expect(remainingBudgetMs(Date.now() - 10_000_000)).toBe(Number.POSITIVE_INFINITY);
  });

  it('reads the env override', () => {
    process.env[ENV] = '60000';
    expect(delegationBudgetMs()).toBe(60000);
  });

  it('reports the remaining milliseconds', () => {
    const start = Date.now();
    const left = remainingBudgetMs(start, 60_000);
    expect(left).toBeGreaterThan(50_000);
    expect(left).toBeLessThanOrEqual(60_000);
  });

  it('expires when the budget is spent', () => {
    expect(budgetExpired(Date.now() - 120_000, 60_000)).toBe(true);
    expect(budgetExpired(Date.now(), 60_000)).toBe(false);
  });

  it('treats a 0 budget as unlimited', () => {
    expect(budgetExpired(Date.now() - 10_000_000, 0)).toBe(false);
    expect(remainingBudgetMs(Date.now() - 10_000_000, 0)).toBe(Number.POSITIVE_INFINITY);
  });

  it('falls back to the default on a bogus env value', () => {
    process.env[ENV] = 'not-a-number';
    expect(delegationBudgetMs()).toBe(DELEGATION_TOTAL_BUDGET_MS);
  });
});

describe('worker budget — what one worker may consume', () => {
  // No wall-clock ceiling any more: the worker follows the STOP RULES (worker-stop-rules.ts).
  it('states the file ceiling + the STOP RULES pointer in the brief, no minutes', () => {
    const lines = workerBudgetLines();
    expect(lines).toContain('25 files');
    expect(lines).toContain('STOP RULES');
    expect(lines).not.toMatch(/minute/);
    expect(lines).toContain('REPORT');
  });
});
