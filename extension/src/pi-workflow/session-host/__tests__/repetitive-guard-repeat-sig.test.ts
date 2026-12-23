/** Unit tests for repeatedToolCallSigs enforcement and policy-rule normalization. */
import { describe, it, expect, vi } from 'vitest';
import { observeToolEnd } from '../repetitive-guard-observers.js';
import { createGuardState } from '../repetitive-guard-state.js';
import { FailureClassTracker } from '../failure-class-tracker.js';
import type { GuardContext } from '../repetitive-guard-context.js';

function makeCtx(): GuardContext {
  const state = createGuardState();
  const ctx = {
    state,
    sessionId: 'test-sess',
    workspaceRoot: 'c:/ws',
    maxCalls: 50,
    enforceBudgets: true,
    classTracker: new FailureClassTracker(),
    digest: { observeEnd: vi.fn() },
    hooks: { onTurnAbort: vi.fn() },
    checkTokenHeadroom: () => false,
    trip: vi.fn((toolName: string, message?: string) => {
      state.tripped = true;
      state.doomLoop = true;
      state.tripMessage = message ?? toolName;
    }),
  } as unknown as GuardContext;
  return ctx;
}

describe('repetitive-guard-observers repeatedToolCallSigs enforcement', () => {
  it('trips on 2nd DANGEROUS_ARG_FORBIDDEN even with different inline code args', () => {
    const ctx = makeCtx();
    observeToolEnd(ctx, {
      toolCallId: 'c1',
      toolName: 'sandbox_exec',
      args: { executable: 'python', args: ['-c', 'print(1)'] },
      result: 'DANGEROUS_ARG_FORBIDDEN: python -c',
      isError: true,
    });
    expect(ctx.trip).not.toHaveBeenCalled();

    observeToolEnd(ctx, {
      toolCallId: 'c2',
      toolName: 'sandbox_exec',
      args: { executable: 'python', args: ['-c', 'import os; print(os.getcwd())'] },
      result: 'DANGEROUS_ARG_FORBIDDEN: python -c',
      isError: true,
    });
    expect(ctx.trip).toHaveBeenCalledTimes(1);
    const msg = String((ctx.trip as ReturnType<typeof vi.fn>).mock.calls[0][1]);
    expect(msg).toMatch(/^TOOL_BUDGET_REACHED/);
    expect(msg).toContain('policy pivot');
    expect(msg).toContain('DANGEROUS_ARG_FORBIDDEN');
    expect(ctx.state.repeatedToolCallSigs.get('sandbox_exec|DANGEROUS_ARG_FORBIDDEN|python')).toBeUndefined();
    expect(ctx.hooks.onTurnAbort).toHaveBeenCalledTimes(1);
  });

  it('trips on 3rd identical non-read/write tool call even when successful', () => {
    const ctx = makeCtx();
    for (let i = 1; i <= 2; i++) {
      observeToolEnd(ctx, {
        toolCallId: `ls-${i}`,
        toolName: 'ls',
        args: { path: '.' },
        result: 'backend/\nextension/',
        isError: false,
      });
    }
    expect(ctx.trip).not.toHaveBeenCalled();

    observeToolEnd(ctx, {
      toolCallId: 'ls-3',
      toolName: 'ls',
      args: { path: '.' },
      result: 'backend/\nextension/',
      isError: false,
    });
    expect(ctx.trip).toHaveBeenCalledTimes(1);
    const msg = String((ctx.trip as ReturnType<typeof vi.fn>).mock.calls[0][1]);
    expect(msg).toMatch(/^TOOL_BUDGET_REACHED/);
    expect(msg).toContain('repeat pivot');
    expect(ctx.state.repeatedToolCallSigs.get('ls|{"path":"."}')).toBeUndefined();
  });

  it('does not trip read tool via repeatedToolCallSigs (handled by tripOnRepeatedRead)', () => {
    const ctx = makeCtx();
    for (let i = 1; i <= 4; i++) {
      observeToolEnd(ctx, {
        toolCallId: `r-${i}`,
        toolName: 'read',
        args: { path: 'AGENTS.md' },
        result: 'content',
        isError: false,
      });
    }
    expect(ctx.state.repeatedToolCallSigs.size).toBe(0);
  });
});
