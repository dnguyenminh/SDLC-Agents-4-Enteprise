/**
 * SA4E-454 dot 8.7.14 — the transient retry at the LLM-CALL level.
 *
 * The user's direction (matching OpenCode `packages/core/src/model-retry.ts`):
 * OpenCode never re-runs the turn from the start — it retries the INDIVIDUAL
 * request and, once the connection is ready, the turn CONTINUES. The peer
 * session executor now retries THIS prompt in place (`retryTransientPrompt`),
 * so the steps already done (session history) survive. The old whole-turn
 * re-run (`runTurnWith429Retry`) was removed — it is what caused the
 * "429 lác đác" + deep-compaction ×8 effect (every retry redid the work).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../../../debug-logger.js', () => ({ debugLog: vi.fn(), debugError: vi.fn() }));
vi.mock('../../session-host/registry.js', () => ({ ensureSessionHost: vi.fn(), evictSessionHost: vi.fn() }));
vi.mock('../session-gateway-state.js', () => ({ learnNewNCtx: vi.fn(() => ({ learned: undefined, isNew: false })) }));
vi.mock('../../../pi-workflow/peer/peer-stop.js', async (importOriginal) => await importOriginal('../peer-stop.js'));

import { PeerSessionExecutor } from '../session-gateway-executor.js';
import { markPeerStopped, isPeerStopped, clearPeerStopped } from '../peer-stop.js';
import type { SessionHost } from '../../session-host/types.js';

const TAB = 'tab-814';
const E429 = 'HTTP 429 {"status":429,"title":"Too Many Requests"}';

function makeExecutor(host: Partial<SessionHost>): PeerSessionExecutor {
  return new PeerSessionExecutor(
    { workspaceRoot: 'ws', tabId: TAB } as never,
    (r) => r,
    host as unknown as SessionHost,
  );
}

const call = { text: 'task prompt', onThinking: vi.fn() } as const;

/** Runs promptTurn while pushing the fake clock through every backoff gap.
 * The rejection is CAPTURED immediately (a handler attached only after the
 * advance would leak an unhandled rejection into vitest). */
async function underFakeTimers<T>(run: () => Promise<T>): Promise<T> {
  vi.useFakeTimers();
  try {
    const settled = Promise.resolve().then(run).then(
      (value) => ({ ok: true as const, value }),
      (err: unknown) => ({ ok: false as const, err }),
    );
    await vi.advanceTimersByTimeAsync(300_000); // 10 retries × (2s..10s + jitter)
    const out = await settled;
    if (!out.ok) throw out.err;
    return out.value;
  } finally {
    vi.useRealTimers();
  }
}

beforeEach(() => { clearPeerStopped(TAB); });
afterEach(() => { clearPeerStopped(TAB); vi.useRealTimers(); });

describe('dot 8.7.14 — the executor retries the PROMPT CALL, the turn continues', () => {
  it('retries 429s in place and returns when the call recovers (session kept)', async () => {
    const promptTurn = vi.fn()
      .mockRejectedValueOnce(new Error(E429))
      .mockRejectedValueOnce(new Error(E429))
      .mockResolvedValueOnce({ text: 'step result' });
    const exec = makeExecutor({ promptTurn } as never);
    const out = await underFakeTimers(() => exec.promptTurn(call.text, undefined, undefined, call.onThinking));
    expect(out).toEqual({ text: 'step result' });
    expect(promptTurn).toHaveBeenCalledTimes(3); // the SAME session, no restart
  });

  it('surfaces RATE_LIMITED with the retry statistics after 10 retries', async () => {
    const promptTurn = vi.fn(async () => { throw new Error(E429); });
    const exec = makeExecutor({ promptTurn } as never);
    await expect(underFakeTimers(() => exec.promptTurn(call.text, undefined, undefined, call.onThinking)))
      .rejects.toThrow(/RATE_LIMITED.*\(retried 10\/10 times, waited ~\d+s\)/);
    expect(promptTurn).toHaveBeenCalledTimes(11); // 1 initial + 10 retries
  });

  it('retries a TIMEOUT the same way (the transient family, dot 8.7.10)', async () => {
    const promptTurn = vi.fn()
      .mockRejectedValueOnce(new Error('request timeout after 60000ms'))
      .mockResolvedValueOnce({ text: 'ok' });
    const exec = makeExecutor({ promptTurn } as never);
    const out = await underFakeTimers(() => exec.promptTurn(call.text, undefined, undefined, call.onThinking));
    expect(out).toEqual({ text: 'ok' });
    expect(promptTurn).toHaveBeenCalledTimes(2);
  });

  it('a STOPPED worker aborts the retry immediately (no more prompt calls)', async () => {
    const promptTurn = vi.fn(async () => { throw new Error(E429); });
    const exec = makeExecutor({ promptTurn } as never);
    markPeerStopped(TAB, 'timeout'); // the stop flag is already up (watchdog / user)
    await expect(exec.promptTurn(call.text, undefined, undefined, call.onThinking))
      .rejects.toThrow(/WORKER_TIMEOUT|WORKER_CANCELLED/);
    expect(promptTurn).toHaveBeenCalledTimes(1); // the initial failure only
  });

  it('a NON-transient failure skips the retry loop (goes to self-heal, rethrown)', async () => {
    const promptTurn = vi.fn(async () => { throw new Error('boom — the tool crashed'); });
    const exec = makeExecutor({ promptTurn } as never);
    await expect(exec.promptTurn(call.text, undefined, undefined, call.onThinking))
      .rejects.toThrow('boom — the tool crashed');
    expect(promptTurn).toHaveBeenCalledTimes(1);
  });
});
