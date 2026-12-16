/**
 * SA4E-454 dot 8.4.1 — Muc 1 + Muc 2 (the 32K window the server REALLY serves).
 *
 * LIVE EVIDENCE (dogfood 2026-12-16 11:40): llama-server answered
 * `args: ["--ctx-size", "65536", "--parallel", "2"]` (the KV pool / 2 slots),
 * but `chat-models-gateway` ignored `status.args` on an "unloaded" model and
 * `openai-model-detect` did not divide by `--parallel`:
 *   - the Chat Picker registered the model with contextWindow = 16384;
 *   - the budget resolved nCtx = 65536;
 *   - `@earendil-works/pi-ai` saw 17.973 > 16.384 and squeezed max_tokens = 1;
 *   - the payload-floor guard was NOT even registered (> 32768 cliff) and its
 *     own gate was `> 32768 → no-op` ⇒ the coordinator died `stop=length`
 *     after ONE token ("Let") although ~14.8K tokens of the window were free.
 */
import { describe, it, expect } from 'vitest';
import { resolveContextBudget } from '../../pi-agent/context-budget-resolver.js';
import { applySmallContextMaxTokensFloor } from '../session-host/payload-max-tokens-floor.js';
import { modelForSession } from '../session-host/create-host-assembly.js';
import { extractModelContextWindow, servedCtxFromArgs } from '../../mcp/providers/openai-model-detect.js';
import { gatewayContextWindow } from '../../chat-panel/chat-models-gateway.js';

const SQUEEZED = {
  model: 'qwen-text',
  max_tokens: 1,
  messages: [{ role: 'system', content: 's'.repeat(30000) }, { role: 'user', content: 'list routes' }],
  tools: [{ type: 'function', function: { name: 'read_code_block', parameters: {} } }],
};

describe('SA4E-454 dot 8.4.1 Muc 1 — model/contextWindow sync + payload floor at every window', () => {
  it('modelForSession clones with the RESOLVED window (16384 registry fallback + budget 32768 ⇒ 32768, registry untouched)', () => {
    const registryModel = { id: 'qwen-text', contextWindow: 16384, maxTokens: 4096 };
    const frozen = JSON.parse(JSON.stringify(registryModel));
    const budget = resolveContextBudget({ modelId: 'qwen-text', nCtxDetected: 32768 });
    expect(budget.nCtx).toBe(32768);
    const synced = modelForSession(registryModel, budget) as { contextWindow: number; maxTokens: number; id: string };
    expect(synced.contextWindow).toBe(32768);
    expect(synced.maxTokens).toBe(4096); // resolveModelMaxTokens keeps the model's own ceiling
    expect(synced.id).toBe('qwen-text');
    expect(registryModel).toEqual(frozen); // the original registry object is NEVER mutated
  });

  it('modelForSession derives maxTokens when the registry omits it; non-object/no-window inputs pass through', () => {
    const budget = resolveContextBudget({ modelId: 'qwen-text', nCtxDetected: 32768 });
    const synced = modelForSession({ id: 'x' }, budget) as { maxTokens: number };
    expect(synced.maxTokens).toBe(Math.max(budget.reserveOutput, Math.floor(32768 * 0.25)));
    expect(modelForSession(undefined, budget)).toBeUndefined();
    expect(modelForSession({ id: 'x' }, { ...budget, nCtx: 0 })).toEqual({ id: 'x' });
  });

  it('payload floor lifts squeezed max_tokens=1 at 32768 AND 65536 when headroom >= 1024', () => {
    for (const ctx of [32768, 65536]) {
      const lifted = applySmallContextMaxTokensFloor({ ...SQUEEZED }, { contextWindow: ctx, modelMaxTokens: 8192 });
      expect(lifted, `no lift at window ${ctx}`).toBeDefined();
      const v = Number(lifted!.max_tokens);
      expect(v).toBeGreaterThanOrEqual(1024);
      expect(v).toBeLessThanOrEqual(8192);
    }
    // a NOT-squeezed max_tokens (>= 1024) stays a no-op at any window
    expect(applySmallContextMaxTokensFloor({ ...SQUEEZED, max_tokens: 4096 }, { contextWindow: 65536, modelMaxTokens: 8192 })).toBeUndefined();
  });
});

describe('SA4E-454 dot 8.4.1 Muc 2 — servedCtxFromArgs divides --ctx-size by --parallel/-np', () => {
  it('["--ctx-size","65536","--parallel","2"] ⇒ 32768 (extract + gateway, the loaded AND unloaded entry)', () => {
    const m = { id: 'qwen-text', status: { value: 'unloaded', args: ['--ctx-size', '65536', '--parallel', '2'] } };
    expect(extractModelContextWindow(m)).toBe(32768);
    expect(gatewayContextWindow(m)).toBe(32768);
  });

  it('["--ctx-size","65536","-np","4"] ⇒ 16384; ["--ctx-size","65536"] (no parallel) ⇒ 65536 (HM7 contract kept)', () => {
    expect(extractModelContextWindow({ id: 'x', status: { args: ['--ctx-size', '65536', '-np', '4'] } })).toBe(16384);
    expect(extractModelContextWindow({ id: 'x', status: { args: ['--ctx-size', '65536'] } })).toBe(65536);
    expect(servedCtxFromArgs(['--ctx-size', '65536'])).toBe(65536);
  });

  it('`-c` and `--flag=value` forms parse; meta.n_ctx still beats args; garbage parallel ⇒ parallel 1', () => {
    expect(extractModelContextWindow({ id: 'x', status: { args: ['-c', '32768', '-np', '2'] } })).toBe(16384);
    expect(servedCtxFromArgs(['--ctx-size=65536', '--parallel=2'])).toBe(32768);
    expect(servedCtxFromArgs(['-c=65536', '-np=2'])).toBe(32768);
    const withMeta = { id: 'x', meta: { n_ctx: 17664 }, status: { args: ['--ctx-size', '65536', '--parallel', '2'] } };
    expect(extractModelContextWindow(withMeta)).toBe(17664);
    expect(gatewayContextWindow(withMeta)).toBe(17664);
    expect(servedCtxFromArgs(['--ctx-size', '65536', '--parallel', 'junk'])).toBe(65536);
    expect(servedCtxFromArgs(undefined)).toBeUndefined();
    expect(servedCtxFromArgs(['--parallel', '2'])).toBeUndefined();
  });
});