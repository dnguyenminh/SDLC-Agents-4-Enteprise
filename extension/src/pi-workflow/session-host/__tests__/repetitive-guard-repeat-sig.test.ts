/** Unit tests for non-aborting repeatedToolCallSigs notices and cross-executable rule normalization. */
import { describe, it, expect, vi } from 'vitest';
import { observeToolEnd } from '../repetitive-guard-observers.js';
import { createGuardState } from '../repetitive-guard-state.js';
import { FailureClassTracker } from '../failure-class-tracker.js';
import type { GuardContext } from '../repetitive-guard-context.js';

function makeCtx(): GuardContext {
  const state = createGuardState();
  return {
    state,
    sessionId: 'test-sess',
    workspaceRoot: 'c:/ws',
    maxCalls: 50,
    enforceBudgets: true,
    classTracker: new FailureClassTracker(),
    digest: { observeEnd: vi.fn() },
    hooks: { onTurnAbort: vi.fn(), onToolEvent: vi.fn() },
    checkTokenHeadroom: () => false,
    trip: vi.fn(),
  } as unknown as GuardContext;
}

describe('repetitive-guard-observers non-aborting policy & repeat notices', () => {
  it('groups python -c and node -e under the same policy key and emits notice WITHOUT aborting', () => {
    const ctx = makeCtx();
    observeToolEnd(ctx, {
      toolCallId: 'c1',
      toolName: 'sandbox_exec',
      args: { executable: 'python', args: ['-c', 'print(1)'] },
      result: 'DANGEROUS_ARG_FORBIDDEN: python -c',
      isError: true,
    });
    expect(ctx.hooks.onToolEvent).not.toHaveBeenCalled();

    observeToolEnd(ctx, {
      toolCallId: 'c2',
      toolName: 'sandbox_exec',
      args: { executable: 'node', args: ['-e', 'console.log(1)'] },
      result: 'DANGEROUS_ARG_FORBIDDEN: node -e',
      isError: true,
    });
    expect(ctx.state.repeatedToolCallSigs.get('sandbox_exec|DANGEROUS_ARG_FORBIDDEN')).toBe(2);
    expect(ctx.trip).not.toHaveBeenCalled();
    expect(ctx.hooks.onTurnAbort).not.toHaveBeenCalled();
    expect(ctx.hooks.onToolEvent).toHaveBeenCalledTimes(1);
    expect(String((ctx.hooks.onToolEvent as ReturnType<typeof vi.fn>).mock.calls[0][0].result)).toContain('DANGEROUS_ARG_FORBIDDEN');
  });

  it('emits advisory notice on 3rd identical non-read/write call WITHOUT aborting', () => {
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
    expect(ctx.hooks.onToolEvent).not.toHaveBeenCalled();

    observeToolEnd(ctx, {
      toolCallId: 'ls-3',
      toolName: 'ls',
      args: { path: '.' },
      result: 'backend/\nextension/',
      isError: false,
    });
    expect(ctx.trip).not.toHaveBeenCalled();
    expect(ctx.hooks.onTurnAbort).not.toHaveBeenCalled();
    expect(ctx.hooks.onToolEvent).toHaveBeenCalledTimes(1);
    expect(String((ctx.hooks.onToolEvent as ReturnType<typeof vi.fn>).mock.calls[0][0].result)).toContain('3 times');
  });

  it('skips read tool (handled by tripOnRepeatedRead)', () => {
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
