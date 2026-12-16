/**
 * DEFECT-CHAT16K-08 Layers 2+3 (the eviction half lives in
 * chat16k-eviction-usage.test.ts, the stop-length half in chat16k-stop-length.test.ts):
 *  - Layer 2: `resolveEffectiveHistoryBudget` caps the 16K historyBudget;
 *  - Layer 3: `applySmallContextMaxTokensFloor` lifts a squeezed `max_tokens: 1`
 *    (< 1024) at ANY window when real headroom >= 1024 — the old `> 32768 →
 *    no-op` gate is GONE (SA4E-454 dot 8.4.1 Muc 1: a stale 16384 registry
 *    window squeezed max_tokens to 1 on a 32K server ⇒ `stop=length` after
 *    "Let") — and the guard is wired into DefaultResourceLoader.
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it, expect, afterEach } from 'vitest';
import { DefaultResourceLoader, SettingsManager } from '@earendil-works/pi-coding-agent';
import { resolveContextBudget } from '../../../pi-agent/context-budget-resolver.js';
import { resolveEffectiveHistoryBudget } from '../session-eviction-hook.js';
import { applySmallContextMaxTokensFloor, estimatePayloadPromptTokens } from '../payload-max-tokens-floor.js';
import { buildHostResourceLoader } from '../host-resources.js';
import { createSkeletonRuntime, emptySkeletonSections } from '../../skeleton/skeleton-wiring.js';

const tmpDirs: string[] = [];
afterEach(async () => {
  for (const d of tmpDirs.splice(0)) await fs.rm(d, { recursive: true, force: true });
});

/** The squeezed payload (max_tokens = 1 with a real ~8.6K-token prompt). */
function floorPayload(): Record<string, unknown> {
  return {
    model: 'qwen-text',
    max_tokens: 1,
    messages: [{ role: 'system', content: 's'.repeat(30000) }, { role: 'user', content: 'list routes' }],
    tools: [{ type: 'function', function: { name: 'read_code_block', parameters: {} } }],
  };
}

/** The REAL loader wiring: registers before_provider_request handlers. */
async function build16kLoader(dir: string): Promise<DefaultResourceLoader> {
  const piCoding = await import('@earendil-works/pi-coding-agent');
  const budget16k = resolveContextBudget({ modelId: 'qwen-text', nCtxDetected: 16384 });
  return buildHostResourceLoader(piCoding, {
    opts: { workspaceRoot: dir, providerId: 'lmstudio', nCtxDetected: 16384 },
    agentDir: dir, settingsManager: SettingsManager.inMemory(), workspacePrompt: 'ws',
    budget: budget16k, steeringBudget: budget16k, tierSmall: true, finalCompress: true,
    peerExtensionFactories: [], skeletonRuntime: createSkeletonRuntime(undefined),
    sections: emptySkeletonSections(), engineCtx: { pin: undefined, contextFiles: [] },
    engineFiles: [], modelMaxTokens: 4096,
  }) as DefaultResourceLoader;
}

describe('DEFECT-CHAT16K-08 — max_tokens floor (Layer 2 + Layer 3)', () => {
  it('Layer 2: caps historyBudget to 5500 for <=16K and keeps full budget for 32K+', () => {
    const b16 = resolveContextBudget({ modelId: 'qwen-text', nCtxDetected: 16384 });
    const b32 = resolveContextBudget({ modelId: 'qwen-text', nCtxDetected: 32768 });
    expect(resolveEffectiveHistoryBudget(b16)).toBe(Math.min(b16.historyBudget, 5500));
    expect(resolveEffectiveHistoryBudget(b32)).toBe(b32.historyBudget);
  });

  it('Layer 3: lifts a squeezed max_tokens=1 at 16K when headroom >= 1024 (non-mutating)', () => {
    const payload = floorPayload();
    const lifted = applySmallContextMaxTokensFloor(payload, { contextWindow: 16384, modelMaxTokens: 4096 });
    expect(lifted).toBeDefined();
    expect(payload.max_tokens).toBe(1); // non-mutating
    const liftedMax = Number(lifted!.max_tokens);
    expect(liftedMax).toBeGreaterThanOrEqual(1024);
    expect(liftedMax).toBeLessThanOrEqual(4096);
    expect(estimatePayloadPromptTokens(payload) + liftedMax).toBeLessThan(16384);
    // Also works for max_completion_tokens
    const mctPayload = { model: 'qwen-text', max_completion_tokens: 1, messages: [{ role: 'user', content: 'hi' }] };
    expect(applySmallContextMaxTokensFloor(mctPayload, { contextWindow: 16384, modelMaxTokens: 4096 })?.max_completion_tokens).toBe(4096);
  });

  it('Layer 3b: tight headroom (or a not-squeezed max_tokens) stays a no-op at ANY window', () => {
    const tight = { model: 'qwen-text', max_tokens: 1, messages: [{ role: 'user', content: 'z'.repeat(55000) }] };
    expect(applySmallContextMaxTokensFloor(tight, { contextWindow: 16384, modelMaxTokens: 4096 })).toBeUndefined();
    // dot 8.4.1 Muc 1: the >32K gate is GONE — 65536 lifts a squeezed max_tokens...
    const lifted64k = applySmallContextMaxTokensFloor(floorPayload(), { contextWindow: 65536, modelMaxTokens: 8192 });
    expect(Number(lifted64k!.max_tokens)).toBeGreaterThanOrEqual(1024);
    expect(Number(lifted64k!.max_tokens)).toBeLessThanOrEqual(8192);
    // ...and a NOT-squeezed max_tokens (>= 1024) stays undefined (old assertion superseded).
    expect(applySmallContextMaxTokensFloor({ ...floorPayload(), max_tokens: 4096 }, { contextWindow: 65536, modelMaxTokens: 8192 })).toBeUndefined();
  });

  it('Layer 3c: the guard is wired into DefaultResourceLoader (before_provider_request)', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'chat16k-floor-'));
    tmpDirs.push(dir);
    const loader = await build16kLoader(dir);
    await loader.reload();
    const handlers = loader.getExtensions().extensions.flatMap((e) => e.handlers.get('before_provider_request') ?? []);
    expect(handlers.length).toBeGreaterThanOrEqual(1);
    const payload = floorPayload();
    const transformed = (await handlers[0]({ type: 'before_provider_request', payload } as never, {} as never)) as { max_tokens?: number };
    expect(transformed?.max_tokens).toBeGreaterThanOrEqual(1024);
  });
});