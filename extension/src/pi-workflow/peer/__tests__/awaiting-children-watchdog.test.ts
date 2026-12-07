/**
 * SA4E-445 fix #7 — the AWAITING-CHILDREN watchdog follows the delegation budget.
 *
 * A coordinator waits for its children on purpose; the children are collected
 * when the delegation wall-clock budget expires. The watchdog must therefore
 * be at least that budget — with the plain worker watchdog (20 min) the
 * coordinator was killed while its workers were still running and the
 * consolidated summary had nowhere to land (the budget is 30 min).
 */
import { describe, it, expect, afterEach } from 'vitest';
import {
  awaitingChildrenWatchdogMs,
  workerWatchdogMs,
} from '../worker-watchdog.js';
import { DELEGATION_TOTAL_BUDGET_MS } from '../delegation-budget.js';

const WATCHDOG_ENV = 'SDLC_WORKER_TIMEOUT_MS';
const BUDGET_ENV = 'SDLC_DELEGATION_BUDGET_MS';

afterEach(() => {
  delete process.env[WATCHDOG_ENV];
  delete process.env[BUDGET_ENV];
});

describe('fix #7 — the awaiting-children watchdog covers the delegation budget', () => {
  it('is at least the delegation budget + 1 min', () => {
    expect(awaitingChildrenWatchdogMs()).toBeGreaterThanOrEqual(DELEGATION_TOTAL_BUDGET_MS + 60_000);
  });

  it('grows when the delegation budget grows', () => {
    process.env[BUDGET_ENV] = String(45 * 60 * 1000);
    expect(awaitingChildrenWatchdogMs()).toBeGreaterThanOrEqual(45 * 60 * 1000 + 60_000);
  });

  it('falls back to the worker watchdog when the budget is unlimited (0)', () => {
    process.env[BUDGET_ENV] = '0';
    expect(awaitingChildrenWatchdogMs()).toBe(workerWatchdogMs());
  });

  it('never shrinks below the worker watchdog', () => {
    process.env[BUDGET_ENV] = '1000';
    expect(awaitingChildrenWatchdogMs()).toBe(workerWatchdogMs());
  });
});
