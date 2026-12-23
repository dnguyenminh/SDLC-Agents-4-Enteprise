/**
 * Review (c): the auto-delegation decider must receive THE TURN'S OWN abort signal
 * (`args.abortSignal`), never the registry's current one (a queued turn replaces it).
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('vscode', () => ({
  workspace: { getConfiguration: vi.fn(() => ({ get: (_k: string, d: unknown) => d, update: vi.fn(async () => undefined) })) },
  window: { createOutputChannel: () => ({ appendLine: vi.fn(), dispose: vi.fn() }) },
}));
vi.mock('../../../debug-logger', () => ({ debugLog: vi.fn(), debugError: vi.fn() }));
import { buildTurnPlan } from '../adapter-session-turn-loop';

describe('buildTurnPlan — own abort signal', () => {
  it('forwards args.abortSignal to ctx.maybeAutoDelegate', async () => {
    const maybeAutoDelegate = vi.fn(async () => undefined);
    const own = new AbortController().signal;
    await buildTurnPlan({ maybeAutoDelegate } as never, { chatInput: 'hi', turnStreamId: 's1', abortSignal: own } as never, 'tab-1');
    expect(maybeAutoDelegate).toHaveBeenCalledWith('tab-1', 'hi', 's1', own);
  });
});
