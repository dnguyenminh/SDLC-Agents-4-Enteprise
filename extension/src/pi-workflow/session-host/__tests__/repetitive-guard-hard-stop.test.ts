/**
 * Live bug (2026-12-23, tab a0088b22): the coordinator called an identical
 * `peer_send` ~40 times (each a PEER_002 envelope) and the turn survived six
 * compactions. 63f6cf52 made the repeated-signature check advisory only, and
 * identical calls never trip `detectPingPongCycle`. An identical call repeated
 * REPEAT_HARD_STOP times in one turn must stop the loop; policy denials stay advisory.
 */
import { describe, it, expect, vi } from 'vitest';
import { observeToolEnd, observeCompactionEnd } from '../repetitive-guard-observers.js';
import { createGuardState } from '../repetitive-guard-state.js';
import { FailureClassTracker } from '../failure-class-tracker.js';
import type { GuardContext } from '../repetitive-guard-context.js';

function makeCtx(): GuardContext {
  return {
    state: createGuardState(), sessionId: undefined, workspaceRoot: 'c:/ws', maxCalls: 500, enforceBudgets: true,
    classTracker: new FailureClassTracker(), digest: { observeEnd: vi.fn() },
    hooks: { onTurnAbort: vi.fn(), onToolEvent: vi.fn() }, checkTokenHeadroom: () => false, trip: vi.fn(),
  } as unknown as GuardContext;
}
const call = (ctx: GuardContext, i: number, name: string, args: unknown, result: string, isError = false): void =>
  observeToolEnd(ctx, { toolCallId: `c${i}`, toolName: name, args, result, isError });

describe('repetitive guard — hard stop on identical calls', () => {
  it('trips on the 5th identical successful non-read call, not before', () => {
    const ctx = makeCtx();
    for (let i = 1; i <= 4; i++) call(ctx, i, 'grep', { pattern: 'x' }, 'a.ts:1: x');
    expect(ctx.trip).not.toHaveBeenCalled();
    call(ctx, 5, 'grep', { pattern: 'x' }, 'a.ts:1: x');
    expect(ctx.trip).toHaveBeenCalledTimes(1);
  });

  it('trips the 40x peer_send PEER_002 loop (error envelope ⇒ isError) by the 3rd call', () => {
    const ctx = makeCtx();
    const env = '{"error":{"code":"PEER_002","message":"Cannot send a peer task to the same tab."}}';
    for (let i = 1; i <= 3; i++) call(ctx, i, 'peer_send', { tabId: 'SELF', message: 'self' }, env, true);
    expect(ctx.trip).toHaveBeenCalled();
  });

  it('never hard-stops polling tools (peer_wait on the same task is legitimate)', () => {
    const ctx = makeCtx();
    for (let i = 1; i <= 8; i++) call(ctx, i, 'peer_wait', { taskId: 't1' }, '{"state":"running","note":"still running"}');
    expect(ctx.trip).not.toHaveBeenCalled();
  });

  it('a successful write/edit resets the counter (state changed — re-running tests is legitimate)', () => {
    const ctx = makeCtx();
    for (let i = 1; i <= 4; i++) call(ctx, i, 'sandbox_exec', { executable: 'npm', args: ['test'] }, 'ok');
    call(ctx, 5, 'edit', { path: 'a.ts' }, 'edited');
    for (let i = 6; i <= 9; i++) call(ctx, i, 'sandbox_exec', { executable: 'npm', args: ['test'] }, 'ok');
    expect(ctx.trip).not.toHaveBeenCalled();
  });

  it('compaction_end does NOT reset the identical-call counters of the turn', () => {
    const ctx = makeCtx();
    for (let i = 1; i <= 3; i++) call(ctx, i, 'grep', { pattern: 'x' }, 'a.ts:1: x');
    observeCompactionEnd(ctx, { aborted: false, result: { estimatedTokensAfter: 1000 } });
    expect(ctx.state.repeatedToolCallSigs.get('grep|{"pattern":"x"}')).toBe(3);
    call(ctx, 4, 'grep', { pattern: 'x' }, 'a.ts:1: x');
    call(ctx, 5, 'grep', { pattern: 'x' }, 'a.ts:1: x');
    expect(ctx.trip).toHaveBeenCalled();
  });
});
