/**
 * Regression (live 2026-12-24, worker `5a39e444`): the watchdog cut turn #1
 * (WORKER_BUDGET_EXCEEDED, 08:40:17); turn #2 started 49 s later and CLEARED
 * the tab stop flag; the cut turn #1 then compacted, resumed and ran 50 more
 * minutes with no task — the worker tab stayed "Working" forever.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
vi.mock('vscode', () => ({}));
import { clearPeerStopped, isPeerTurnStopped, markPeerStopped, peerTurnEpoch, resetPeerStopped } from '../peer-stop.js';
import { runWorkerWorkLoop } from '../worker-work-loop.js';
import type { PeerSessionTurnExecutor } from '../types.js';

describe('stale worker turn (zombie) stop', () => {
  beforeEach(() => resetPeerStopped());

  it('a newer turn on the tab stops the older turn even after the flag is cleared', () => {
    clearPeerStopped('w');                 // turn #1 starts
    const turn1 = peerTurnEpoch('w');
    markPeerStopped('w', 'timeout');       // watchdog cut
    expect(isPeerTurnStopped('w', turn1)).toBe(true);
    clearPeerStopped('w');                 // turn #2 starts — the flag is cleared
    const turn2 = peerTurnEpoch('w');
    expect(isPeerTurnStopped('w', turn1)).toBe(true);  // the zombie still stops
    expect(isPeerTurnStopped('w', turn2)).toBe(false); // the new turn runs
  });

  it('a stopped loop never starts a compaction nor a new prompt', async () => {
    const compact = vi.fn(async () => ({ tokensBefore: 28000, tokensAfter: 5000, summary: 's' }));
    const promptTurn = vi.fn(async () => ({ text: '', toolCalls: [] }));
    const host = { compact, promptTurn, abort: vi.fn() } as unknown as PeerSessionTurnExecutor;
    // The cut turn ended on a headroom checkpoint at 90% of a 32K window — eligible for compaction.
    const first = { text: '', toolCalls: [{ name: 'read' }], stopReason: 'batch-budget-reached', tripReason: 'TOKEN_HEADROOM_REACHED', usedTokens: 26000 };
    await runWorkerWorkLoop(host, first as never, { turnOrigin: 'peer' }, undefined, undefined,
      { nCtx: 32768, shouldStop: () => true } as never);
    expect(compact).not.toHaveBeenCalled();
    expect(promptTurn).not.toHaveBeenCalled();
  });
});
