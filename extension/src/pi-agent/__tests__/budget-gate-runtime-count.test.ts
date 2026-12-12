/**
 * SA4E-422 — gate wiring for the REAL runtime token count (AC1/AC2/AC5).
 * The runtime count drives the initial measurement; escalation variants fall
 * back to estimates. Integration: qwen 32k budget breakdown + REJECT proof.
 */

import { describe, it, expect, vi } from 'vitest';
import { measureStaticAssembly, PiContextBudgetExceededError } from '../budget-gate';
import { runSessionBudgetGate } from '../session-budget-gate';
import { resolveContextBudget } from '../context-budget-resolver';
import { measureStaticTokensForProvider } from '../token-counter';
import { DEFAULT_TIMEOUT_MS } from '../runtime-tokenizer';

/** base/system-prompt share, derived empirically (no hardcoded constants in test). */
const basePromptTokens = measureStaticAssembly({
  contextFiles: [],
  compress: false,
  workspacePrompt: '',
  toolSchemaTokens: 0,
}).staticTokens;

describe('SA4E-422 measureStaticAssembly with runtime count', () => {
  it('uses the REAL count when provided and untransformed', () => {
    const files = [{ content: 'x'.repeat(40000) }]; // ~10000 estimated tokens
    const estimated = measureStaticAssembly({ contextFiles: files, compress: false, workspacePrompt: 'y'.repeat(400), toolSchemaTokens: 100 });
    const real = measureStaticAssembly({ contextFiles: files, compress: false, workspacePrompt: 'y'.repeat(400), toolSchemaTokens: 100, runtimeStaticTokens: 5000 });
    expect(real.staticTokens).toBe(5000 + basePromptTokens + 100);
    expect(real.staticTokens).toBeLessThan(estimated.staticTokens);
  });

  it('ignores the runtime count for transformed (compressed) measurements', () => {
    const files = [{ content: 'x'.repeat(40000) }];
    const estimatedCompressed = measureStaticAssembly({ contextFiles: files, compress: true, workspacePrompt: '', toolSchemaTokens: 0 });
    const withRuntime = measureStaticAssembly({
      contextFiles: files, compress: true, workspacePrompt: '', toolSchemaTokens: 0, runtimeStaticTokens: 5000,
    });
    expect(withRuntime.staticTokens).toBe(estimatedCompressed.staticTokens); // falls back to estimates
  });
});

describe('SA4E-422 session gate uses runtime count (real tokenizer drives decisions)', () => {
  const files = [{ content: 'small file' }];
  const base = {
    loadFiles: () => files,
    workspacePrompt: 'p',
    toolSchemaTokens: 100,
    minToolSchemaTokens: 10,
    shouldCompress: false,
  };

  it('runtime count over budget TRIGGERS the escalation ladder (decision driven by real count)', () => {
    const budget = resolveContextBudget({ modelId: 'qwen', nCtxDetected: 32768 });
    const without = runSessionBudgetGate(budget, { ...base });
    expect(without.outcome.escalations).toHaveLength(0); // tiny estimates → nothing fired
    const withRuntime = runSessionBudgetGate(budget, { ...base, runtimeStaticCount: budget.staticBudget * 2 });
    expect(withRuntime.outcome.escalations.length).toBeGreaterThan(0); // real count fired the ladder
  });

  it('REJECT when even the escalation ladder cannot fit the content (fail-safe)', () => {
    const budget = resolveContextBudget({ modelId: 'qwen', nCtxDetected: 32768 });
    const heavy = [{ content: 'x'.repeat(300000) }]; // ~75k estimated at every ladder step
    expect(() =>
      runSessionBudgetGate(budget, {
        ...base,
        loadFiles: () => heavy,
        runtimeStaticCount: 90000, // real tokenizer agrees it is oversized
      }),
    ).toThrow(PiContextBudgetExceededError);
  });

  it('qwen 32k breakdown: real count just under budget → initial measurement is the real one (AC5)', () => {
    const budget = resolveContextBudget({ modelId: 'qwen', nCtxDetected: 32768 });
    expect(budget.nCtx).toBe(32768);
    const runtimeCount = budget.staticBudget - basePromptTokens - 100 - 50; // 50-token headroom
    const result = runSessionBudgetGate(budget, { ...base, runtimeStaticCount: runtimeCount });
    expect(result.outcome.staticTokens).toBe(runtimeCount + basePromptTokens + 100);
    expect(result.outcome.escalations).toHaveLength(0);
    expect(['ALLOW', 'WARN']).toContain(result.outcome.decision);
  });
});

describe('DEFECT-LIVE-03 — small-tier (16K, shouldCompress=true) honors live runtimeStaticCount & 5s /tokenize timeout', () => {
  it('uses runtimeStaticCount on initial measurement when shouldCompress=true (16K small tier)', () => {
    const budget16k = resolveContextBudget({ modelId: 'qwen-text', nCtxDetected: 16384 });
    const files = [{ content: 'x'.repeat(28000) }]; // ~7,000 heuristic tokens
    const result = runSessionBudgetGate(budget16k, {
      loadFiles: () => files,
      workspacePrompt: 'w',
      toolSchemaTokens: 500,
      minToolSchemaTokens: 200,
      shouldCompress: true, // small tier forces provisional compression
      runtimeStaticCount: 3100, // real /tokenize count on compressed payload
    });
    expect(result.outcome.staticTokens).toBe(3100 + basePromptTokens + 500);
    expect(result.outcome.escalations).toEqual([]);
    expect(result.shouldCompress).toBe(true);
    expect(result.minLoadout).toBe(false);
  });

  it('measureStaticTokensForProvider compresses files before calling /tokenize when opts.compress=true', async () => {
    let sentContent = '';
    const fetchFn = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      sentContent = JSON.parse(String(init?.body ?? '{}')).content;
      return { ok: true, status: 200, json: async () => ({ tokens: new Array(123).fill(1) }) } as unknown as Response;
    }) as unknown as typeof fetch;

    const raw = '# Guide\n<!-- hidden comment -->\nTip: strippable boilerplate\nKeep this line.';
    const count = await measureStaticTokensForProvider(
      { providerId: 'lmstudio', baseUrl: 'http://127.0.0.1:8080/v1', fetchFn },
      [{ content: raw }],
      'ws-prompt',
      { compress: true },
    );
    expect(count).toBe(123);
    expect(sentContent).not.toContain('<!-- hidden comment -->');
    expect(sentContent).toContain('Keep this line.');
    expect(DEFAULT_TIMEOUT_MS).toBeGreaterThanOrEqual(4000);
  });
});
