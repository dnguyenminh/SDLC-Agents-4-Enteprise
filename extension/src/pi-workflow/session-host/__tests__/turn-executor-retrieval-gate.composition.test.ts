/**
 * SA4E-472 (gate B2-1) — composition-level proof: the Self-RAG gate is built by the PRODUCTION factory
 * (`createPreTurnRetrievalGate`, the one create-host-surface.ts calls) and takes effect in the real
 * turn executor before `session.prompt`. Only the MCP bridge and the backend admin-config fetch are faked.
 */
import { describe, it, expect, vi } from 'vitest';
import { createSessionPromptTurn } from '../turn-executor.js';
import { createPreTurnRetrievalGate } from '../../../chat/engine/rag-grader/pre-turn-gate.js';
import type { ContextBudget } from '../../../pi-agent/models/ContextBudget.js';

const BUDGET: ContextBudget = { nCtx: 16384, reserveOutput: 2000, safetyMargin: 1311, staticBudget: 9151, historyBudget: 3922 };
const kbRag = (selfRagEnabled: boolean) => ({
  config: { kbRag: {
    selfRagEnabled, selfRagRetrieveThreshold: 0.5, selfRagSegmentThreshold: 0.6,
    selfRagMaxRetryRounds: 0, selfRagRetryTokenBudget: 2000, selfRagGraderTimeoutMs: 2000,
  } },
});

function harness(enabled: boolean) {
  const callTool = vi.fn(async () => '');
  const fetchFn = vi.fn(async () => ({ ok: true, status: 200, json: async () => kbRag(enabled) }) as unknown as Response);
  const gate = createPreTurnRetrievalGate({
    workspaceRoot: process.cwd(), mcpBridge: { callTool },
    engineSessionConfig: { baseUrl: 'http://backend', fetchFn: fetchFn as never },
  });
  const session = { subscribe: vi.fn(() => () => undefined), prompt: vi.fn(async () => undefined), abort: vi.fn() };
  const promptTurn = createSessionPromptTurn(
    session, 'small', BUDGET, () => undefined, undefined, undefined, process.cwd(), 'tab-1',
    undefined, undefined, undefined, undefined, gate,
  );
  return { callTool, session, promptTurn, gate };
}

describe('Self-RAG gate wired into the production turn path (B2-1)', () => {
  it('factory returns no gate without an MCP bridge / engine config', () => {
    expect(createPreTurnRetrievalGate({ workspaceRoot: '.' })).toBeUndefined();
  });

  it('flag ON + greeting => SKIP: no retrieval tool call, prompt sent unchanged', async () => {
    const h = harness(true);
    await h.promptTurn('hello there');
    expect(h.callTool).not.toHaveBeenCalled();
    expect(h.session.prompt).toHaveBeenCalledTimes(1);
    expect((h.session.prompt.mock.calls[0] as unknown as string[])[0]).toContain('hello there');
  });

  it('flag ON + knowledge question => RETRIEVE: code_search is called before the prompt', async () => {
    const h = harness(true);
    await h.promptTurn('what is the function that resolves tool budgets in the api module?');
    expect(h.callTool).toHaveBeenCalled();
    expect(h.callTool.mock.calls.some((c) => (c as unknown[])[0] === 'code_search')).toBe(true);
    expect(h.session.prompt).toHaveBeenCalledTimes(1);
  });

  it('flag OFF => no retrieval is added at all (behavior unchanged)', async () => {
    const h = harness(false);
    await h.promptTurn('what is the function that resolves tool budgets in the api module?');
    expect(h.callTool).not.toHaveBeenCalled();
    expect(h.session.prompt).toHaveBeenCalledTimes(1);
  });

  it('peer/host-control turns never run the gate', async () => {
    const h = harness(true);
    await h.promptTurn('what is the function that resolves tool budgets in the api module?', undefined, undefined, undefined, { turnOrigin: 'peer' } as never);
    expect(h.callTool).not.toHaveBeenCalled();
  });
});
