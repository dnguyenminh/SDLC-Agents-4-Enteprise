/**
 * SA4E-445 — context budget resolution (API-first, NO hardcode).
 *
 * The context window comes from the LLM API (provider `meta.n_ctx`,
 * `nCtxDetected`), resolved fresh at session creation. There is NO registry
 * override and NO assumed 8K cap: the registry/default are only fallbacks when
 * the API gives nothing. `isPeerWorker` does not alter the window.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../logger', () => ({
  logger: {
    trace: vi.fn(),
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

import { logger } from '../../logger';
import {
  DEFAULT_CONTEXT_WINDOW,
  resolveContextBudget,
} from '../context-budget-resolver';
import { usableTokensOf } from '../models/ContextBudget';

describe('SA4E-445 context budget — API-first (no hardcode)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('uses the API-detected window for a worker on a KNOWN model (no registry override)', () => {
    // qwen-text registry = 16384, but the API probe says 8960 → API wins.
    const worker = resolveContextBudget({ modelId: 'qwen-text', nCtxDetected: 8960, isPeerWorker: true });
    expect(worker.nCtx).toBe(8960); // API value, NOT the hardcoded registry 16384
  });

  it('does NOT cap an UNKNOWN-model worker to 8192 (API value is used as-is)', () => {
    const worker = resolveContextBudget({ modelId: 'auto', nCtxDetected: 16384, isPeerWorker: true });
    expect(worker.nCtx).toBe(16384); // no cap
    expect(worker).toEqual({
      nCtx: 16384,
      reserveOutput: 2000, // 'auto' has no registry entry → MIN_RESERVE_TOKENS
      safetyMargin: 1311, // ceil(16384 × 0.08)
      staticBudget: 9151, // floor(13073 × 0.70)
      historyBudget: 3922, // 13073 - 9151
    });

    // A worker whose API window is already small is untouched.
    const smallWorker = resolveContextBudget({ modelId: 'auto', nCtxDetected: 4096, isPeerWorker: true });
    expect(smallWorker.nCtx).toBe(4096);
  });

  it('derives the budget from the EFFECTIVE (API) window (70/30 split)', () => {
    const worker = resolveContextBudget({ modelId: 'qwen-text', nCtxDetected: 8960, isPeerWorker: true });

    expect(worker).toEqual({
      nCtx: 8960, // API window
      reserveOutput: 2048, // registry maxOutput
      safetyMargin: 717, // ceil(8960 × 0.08)
      staticBudget: 4336, // floor(6195 × 0.70)
      historyBudget: 1859, // 6195 - 4336
    });
    expect(usableTokensOf(worker)).toBe(6195);
    expect(worker.staticBudget + worker.historyBudget).toBe(usableTokensOf(worker));
  });

  it('treats workers and the coordinator the SAME (no worker-only cap)', () => {
    const worker = resolveContextBudget({ modelId: 'auto', nCtxDetected: 16384, isPeerWorker: true });
    const coordinator = resolveContextBudget({ modelId: 'auto', nCtxDetected: 16384 });
    expect(worker.nCtx).toBe(coordinator.nCtx); // identical — no special cap

    // Fallback chain when the API gives nothing: registry → default.
    expect(resolveContextBudget({ modelId: 'qwen' }).nCtx).toBe(32768);
    expect(resolveContextBudget({ modelId: 'llama-unknown' }).nCtx).toBe(DEFAULT_CONTEXT_WINDOW);
  });

  it('uses the PROVIDER-detected window (the registry is not a floor)', () => {
    const coordinator = resolveContextBudget({ modelId: 'qwen', nCtxDetected: 16384 });
    expect(coordinator.nCtx).toBe(16384);
    expect(coordinator.reserveOutput).toBe(2048);
  });

  it('logs the resolved budget with the EFFECTIVE (API) window', () => {
    resolveContextBudget({ modelId: 'qwen-text', nCtxDetected: 8960, isPeerWorker: true });

    expect(logger.info).toHaveBeenCalledWith(
      'Context budget resolved',
      expect.objectContaining({
        modelId: 'qwen-text',
        source: 'provider',
        nCtx: 8960, // API window, not the registry 16384
      })
    );
  });
});