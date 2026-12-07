/**
 * DEFECT-CHAT16K-08 & DEFECT-CHAT16K-09 — Unit tests:
 *  - CHAT16K-08 Layer 1: shallow-clone assistant `usage` reset to 0 after eviction / on small tier
 *    (never mutating original transcript) so real `@earendil-works/pi-ai` `estimateContextTokens`
 *    recomputes < 12,288 and `clampMaxTokensToContext` returns >> 1 (never 1!).
 *  - CHAT16K-08 Layer 2: `resolveEffectiveHistoryBudget` caps 16K historyBudget to 2800.
 *  - CHAT16K-08 Layer 3: `applySmallContextMaxTokensFloor` & `before_provider_request` extension
 *    lift squeezed `max_tokens: 1` safely when real headroom >= 1024, no-op when headroom < 1024.
 *  - CHAT16K-09: `stopReason === 'length'` with empty response throws `SessionPromptError`
 *    (`PI_OUTPUT_TRUNCATED_EMPTY`); partial non-empty response does NOT throw.
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it, expect, afterEach } from 'vitest';
import type { Message } from '@earendil-works/pi-ai';
import { estimateContextTokens } from '@earendil-works/pi-ai/utils/estimate';
import { clampMaxTokensToContext } from '@earendil-works/pi-ai/api/simple-options';
import { DefaultResourceLoader, SettingsManager } from '@earendil-works/pi-coding-agent';
import { resolveContextBudget } from '../../../pi-agent/context-budget-resolver.js';
import {
  applySessionContextEviction,
  resolveEffectiveHistoryBudget,
  SMALL_TIER_HISTORY_BUDGET_CAP,
} from '../session-eviction-hook.js';
import {
  applySmallContextMaxTokensFloor,
  estimatePayloadPromptTokens,
} from '../payload-max-tokens-floor.js';
import { buildHostResourceLoader } from '../host-resources.js';
import { createSkeletonRuntime, emptySkeletonSections } from '../../skeleton/skeleton-wiring.js';
import { createSessionPromptTurn } from '../turn-executor.js';
import { OUTPUT_TRUNCATED_EMPTY_MESSAGE, SessionPromptError } from '../prompt-error.js';

const tmpDirs: string[] = [];
afterEach(async () => {
  for (const d of tmpDirs.splice(0)) await fs.rm(d, { recursive: true, force: true });
});

describe('DEFECT-CHAT16K-08 — Prevent pi-ai max_tokens=1 clamp on 16K', () => {
  it('Layer 1: resets stale assistant usage on shallow clone without mutating original, lifting clampMaxTokensToContext >> 1', () => {
    const staleAssistant = {
      role: 'assistant',
      content: [{ type: 'toolCall', id: 'tc-1', name: 'search_symbols', arguments: { query: 'routes' } }],
      api: 'openai-completions',
      provider: 'lmstudio',
      model: 'qwen-text',
      stopReason: 'toolUse',
      timestamp: 1000,
      usage: { input: 12000, output: 651, cacheRead: 0, cacheWrite: 0, totalTokens: 12651, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    } as unknown as Message;

    const messages: Message[] = [
      { role: 'system', content: 'System prompt '.repeat(800), timestamp: 1 } as Message,
      { role: 'user', content: 'Inspect routes', timestamp: 10 } as Message,
      staleAssistant,
      { role: 'toolResult', toolCallId: 'tc-1', toolName: 'search_symbols', content: [{ type: 'text', text: 'x'.repeat(12000) }], isError: false, timestamp: 1100 } as Message,
      { role: 'assistant', content: [{ type: 'text', text: 'Reviewed.' }], stopReason: 'stop', timestamp: 1200, usage: { input: 12100, output: 551, cacheRead: 0, cacheWrite: 0, totalTokens: 12651, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } } as unknown as Message,
      { role: 'user', content: 'Now check handler', timestamp: 1300 } as Message,
    ];

    const model16k = { contextWindow: 16384, maxTokens: 4096 } as never;
    // Before fix: stale usage (12,651) makes pi-ai clamp max_tokens to 1!
    expect(estimateContextTokens({ messages } as never).tokens).toBeGreaterThanOrEqual(12288);
    expect(clampMaxTokensToContext(model16k, { messages } as never, 4096)).toBe(1);

    const budget16k = resolveContextBudget({ modelId: 'qwen-text', nCtxDetected: 16384 });
    const effectiveBudget = resolveEffectiveHistoryBudget(budget16k);
    // SA4E-445 X1: the effective budget is min(historyBudget, cap) — never above the cap.
    expect(effectiveBudget).toBe(Math.min(budget16k.historyBudget, SMALL_TIER_HISTORY_BUDGET_CAP));
    expect(effectiveBudget).toBeLessThanOrEqual(SMALL_TIER_HISTORY_BUDGET_CAP);
    // SA4E-445: peer workers keep the FULL history budget (no 2800 cap) so they
    // can accumulate tool results while reviewing files.
    expect(resolveEffectiveHistoryBudget(budget16k, true)).toBe(budget16k.historyBudget);

    const { messages: out, usageResetCount } = applySessionContextEviction(messages, {
      historyBudgetTokens: effectiveBudget,
      nCtx: 16384,
    });
    expect(usageResetCount).toBeGreaterThanOrEqual(1);
    // Original transcript objects MUST NOT be mutated!
    expect((staleAssistant as unknown as { usage: { totalTokens: number } }).usage.totalTokens).toBe(12651);
    // Shallow-cloned assistant messages have zeroed usage
    for (const m of out) {
      if ((m as { role?: string }).role === 'assistant') {
        expect((m as unknown as { usage?: { totalTokens: number } }).usage?.totalTokens).toBe(0);
      }
    }
    // Real pi-ai estimateContextTokens recomputes from post-eviction messages (< 12,288) -> maxTokens >> 1!
    const afterEst = estimateContextTokens({ messages: out } as never).tokens;
    expect(afterEst).toBeLessThan(12288);
    expect(clampMaxTokensToContext(model16k, { messages: out } as never, 4096)).toBeGreaterThan(1024);
  });

  it('strips historical thinking blocks and resets assistant usage via applySessionContextEviction', () => {
    const rawMessages: Message[] = [
      { role: 'system', content: 'System prompt' } as Message,
      { role: 'user', content: 'First query' } as Message,
      {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: 'Very long historical thinking block '.repeat(200) },
          { type: 'toolCall', id: 'tc-old-1', name: 'search_symbols', arguments: { q: 'status' } },
        ],
        usage: { totalTokens: 1500, input: 1400, output: 100 },
      } as unknown as Message,
      { role: 'toolResult', toolCallId: 'tc-old-1', content: [{ type: 'text', text: 'result' }] } as unknown as Message,
      {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: 'Another long historical thinking block '.repeat(200) },
          { type: 'text', text: 'Here is the answer.' },
        ],
        usage: { totalTokens: 2000, input: 1900, output: 100 },
      } as unknown as Message,
      { role: 'user', content: 'Second query' } as Message,
    ];

    const { messages: out, thinkingStrippedCount } = applySessionContextEviction(rawMessages, {
      historyBudgetTokens: 10000,
    });

    expect(thinkingStrippedCount).toBe(2);

    const asst1 = out[2] as unknown as { content: Array<{ type: string }> };
    expect(asst1.content.some((b) => b.type === 'thinking')).toBe(false);
    expect(asst1.content).toEqual([
      { type: 'toolCall', id: 'tc-old-1', name: 'search_symbols', arguments: { q: 'status' } },
    ]);

    const asst2 = out[4] as unknown as { content: Array<{ type: string; text: string }> };
    expect(asst2.content.some((b) => b.type === 'thinking')).toBe(false);
    expect(asst2.content).toEqual([{ type: 'text', text: 'Here is the answer.' }]);

    // Raw transcript messages are NOT mutated!
    expect((rawMessages[2] as unknown as { content: unknown[] }).content).toHaveLength(2);
    expect((rawMessages[4] as unknown as { content: unknown[] }).content).toHaveLength(2);
  });

  it('Layer 2: caps historyBudget to 5500 for <=16K and keeps full budget for 32K+', () => {
    const b16 = resolveContextBudget({ modelId: 'qwen-text', nCtxDetected: 16384 });
    const b32 = resolveContextBudget({ modelId: 'qwen-text', nCtxDetected: 32768 });
    expect(resolveEffectiveHistoryBudget(b16)).toBe(Math.min(b16.historyBudget, 5500));
    expect(resolveEffectiveHistoryBudget(b32)).toBe(b32.historyBudget);
  });

  it('Layer 3: lifts squeezed max_tokens=1 on 16K payload when headroom >= 1024, skips when tight or >32K, wires into DefaultResourceLoader', async () => {
    const mediumPayload = {
      model: 'qwen-text',
      max_tokens: 1,
      messages: [{ role: 'system', content: 's'.repeat(30000) }, { role: 'user', content: 'list routes' }],
      tools: [{ type: 'function', function: { name: 'read_code_block', parameters: {} } }],
    };
    const lifted = applySmallContextMaxTokensFloor(mediumPayload, { contextWindow: 16384, modelMaxTokens: 4096 });
    expect(lifted).toBeDefined();
    expect(mediumPayload.max_tokens).toBe(1); // non-mutating
    const liftedMax = Number(lifted!.max_tokens);
    expect(liftedMax).toBeGreaterThanOrEqual(1024);
    expect(liftedMax).toBeLessThanOrEqual(4096);
    expect(estimatePayloadPromptTokens(mediumPayload) + liftedMax).toBeLessThan(16384);

    // Also works for max_completion_tokens
    const mctPayload = { model: 'qwen-text', max_completion_tokens: 1, messages: [{ role: 'user', content: 'hi' }] };
    const liftedMct = applySmallContextMaxTokensFloor(mctPayload, { contextWindow: 16384, modelMaxTokens: 4096 });
    expect(liftedMct?.max_completion_tokens).toBe(4096);

    // Does NOT lift when real headroom < 1024 (avoids HTTP 400)
    const tightPayload = { model: 'qwen-text', max_tokens: 1, messages: [{ role: 'user', content: 'z'.repeat(55000) }] };
    expect(applySmallContextMaxTokensFloor(tightPayload, { contextWindow: 16384, modelMaxTokens: 4096 })).toBeUndefined();

    // No-op on >32K context window
    expect(applySmallContextMaxTokensFloor(mediumPayload, { contextWindow: 65536, modelMaxTokens: 8192 })).toBeUndefined();

    // Real DefaultResourceLoader registers before_provider_request handler on 16K
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'chat16k-floor-'));
    tmpDirs.push(dir);
    const piCoding = await import('@earendil-works/pi-coding-agent');
    const budget16k = resolveContextBudget({ modelId: 'qwen-text', nCtxDetected: 16384 });
    const loader = buildHostResourceLoader(piCoding, {
      opts: { workspaceRoot: dir, providerId: 'lmstudio', nCtxDetected: 16384 },
      agentDir: dir,
      settingsManager: SettingsManager.inMemory(),
      workspacePrompt: 'ws',
      budget: budget16k,
      steeringBudget: budget16k,
      tierSmall: true,
      finalCompress: true,
      peerExtensionFactories: [],
      skeletonRuntime: createSkeletonRuntime(undefined),
      sections: emptySkeletonSections(),
      engineCtx: { pin: undefined, contextFiles: [] },
      engineFiles: [],
      modelMaxTokens: 4096,
    }) as DefaultResourceLoader;
    await loader.reload();
    const handlers = loader.getExtensions().extensions.flatMap((e) => e.handlers.get('before_provider_request') ?? []);
    expect(handlers.length).toBeGreaterThanOrEqual(1);
    const transformed = (await handlers[0]({ type: 'before_provider_request', payload: mediumPayload } as never, {} as never)) as { max_tokens?: number };
    expect(transformed?.max_tokens).toBeGreaterThanOrEqual(1024);
  });
});

describe('DEFECT-CHAT16K-09 — Surface stopReason === "length" with empty response as SessionPromptError', () => {
  it('throws SessionPromptError (PI_OUTPUT_TRUNCATED_EMPTY) when stopReason=length and only 1-token thinking was produced', async () => {
    const listeners: Array<(e: unknown) => void> = [];
    const session = {
      messages: [] as unknown[],
      subscribe: (fn: (e: unknown) => void) => { listeners.push(fn); return () => {}; },
      prompt: async () => {
        const msg = { role: 'assistant', content: [{ type: 'thinking', thinking: 'Let' }], stopReason: 'length' };
        session.messages.push(msg);
        for (const fn of listeners) {
          fn({ type: 'message_update', assistantMessageEvent: { type: 'thinking_delta', delta: 'Let' } });
          fn({ type: 'message_end', message: msg });
        }
      },
    };
    const budget16k = resolveContextBudget({ modelId: 'qwen-text', nCtxDetected: 16384 });
    const promptTurn = createSessionPromptTurn(session, 'small', budget16k, () => undefined);
    await expect(promptTurn('Explain routes')).rejects.toThrow(SessionPromptError);
    await expect(promptTurn('Explain routes')).rejects.toThrow(OUTPUT_TRUNCATED_EMPTY_MESSAGE);
  });

  it('does NOT throw when stopReason=length still produced non-empty response text', async () => {
    const listeners: Array<(e: unknown) => void> = [];
    const session = {
      subscribe: (fn: (e: unknown) => void) => { listeners.push(fn); return () => {}; },
      prompt: async () => {
        for (const fn of listeners) {
          fn({ type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta: 'Partial answer here' } });
          fn({ type: 'message_end', message: { role: 'assistant', content: [{ type: 'text', text: 'Partial answer here' }], stopReason: 'length' } });
        }
      },
    };
    const budget16k = resolveContextBudget({ modelId: 'qwen-text', nCtxDetected: 16384 });
    const promptTurn = createSessionPromptTurn(session, 'small', budget16k, () => undefined);
    await expect(promptTurn('Explain routes')).resolves.toMatchObject({ text: 'Partial answer here', stopReason: 'length' });
  });
});
