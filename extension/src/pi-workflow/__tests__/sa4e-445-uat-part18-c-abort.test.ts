/** SA4E-445 Part 18C - P3: onTurnAbort closes dangling tool calls. */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { GuardState, createGuardState } from '../session-host/repetitive-guard-state.js';
import { checkTokenHeadroom } from '../session-host/repetitive-guard-events.js';
import { createAbortContext } from './helpers/sa4e-445-uat-part18-c-abort-helpers.js';

/** Helper: create a guard context with headroom budget configured. */
function createHeadroomContext() {
  const state = createGuardState(1000);
  return {
    state,
    enforceBudgets: true,
    usableBudget: 100,
    headroomRatio: 0.7,
    maxCalls: 25,
    trip: vi.fn(),
    hooks: {
      onTurnAbort: vi.fn(),
      onToolEvent: vi.fn(),
    },
  };
}

describe('SA4E-445 Part 18C - P3 Abort + Dangling Calls', () => {
  beforeEach(() => {});
  afterEach(() => {});

  it('P3: checkTokenHeadroom calls onTurnAbort', () => {
    const ctx = createHeadroomContext() as any;

    // Set usedTokens above headroom threshold
    ctx.state.usedTokens = 80; // 70% of 100 = 70, so 80 should trip

    const result = checkTokenHeadroom(ctx, 'test-tool');

    // Should have tripped
    expect(result).toBe(true);
    // onTurnAbort should have been called
    expect(ctx.hooks.onTurnAbort).toHaveBeenCalledTimes(1);
  });

  it('P3: onTurnAbort closes pending calls', () => {
    const ctx = createAbortContext();

    // Call onTurnAbort
    ctx.hooks.onTurnAbort();

    // Both pending calls should be cleared
    expect(ctx.state.pendingCalls.size).toBe(0);
  });
});