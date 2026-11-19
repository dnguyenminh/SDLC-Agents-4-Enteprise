/**
 * DEFECT-CHAT16K-03 — Unit tests for buildGatewayModels reading maxOutputTokens
 * and capping maxTokens safely for small context windows (<= 32768).
 */

import { describe, it, expect } from 'vitest';
import { buildGatewayModels, createGatewayProvider } from '../pi-gateway-provider.js';

describe('DEFECT-CHAT16K-03 — buildGatewayModels maxOutputTokens & small-context cap', () => {
  it('reads camelCase maxOutputTokens (from chat-models.ts) instead of ignoring it', () => {
    const models = buildGatewayModels(
      [{ id: 'large-model', name: 'Large', contextWindow: 128000, maxOutputTokens: 8192 }],
      'openai',
      'http://127.0.0.1:1234/v1',
      'openai-completions',
    );
    expect(models[0].contextWindow).toBe(128000);
    expect(models[0].maxTokens).toBe(8192);
  });

  it('caps maxTokens to <= 25% of contextWindow (min 512) when contextWindow <= 32768', () => {
    const models = buildGatewayModels(
      [
        { id: 'qwen-16k-default', contextWindow: 16384 },
        { id: 'qwen-16k-high-out', contextWindow: 16384, maxOutputTokens: 12000 },
        { id: 'qwen-16k-low-out', contextWindow: 16384, maxOutputTokens: 2048 },
        { id: 'qwen-32k-default', contextWindow: 32768 },
        { id: 'tiny-1k', contextWindow: 1024 },
      ],
      'lmstudio',
      'http://127.0.0.1:1234/v1',
      'openai-completions',
    );

    expect(models[0].maxTokens).toBe(4096);
    expect(models[1].maxTokens).toBe(4096);
    expect(models[2].maxTokens).toBe(2048);
    expect(models[3].maxTokens).toBe(8192);
    expect(models[4].maxTokens).toBe(512);
    for (const m of models) {
      expect(m.maxTokens).toBeLessThanOrEqual(m.contextWindow);
    }
  });

  it('falls back through max_output_tokens / max_completion_tokens / max_tokens / 16384', () => {
    const models = buildGatewayModels(
      [
        { id: 'm1', contextWindow: 65536, max_output_tokens: 6000 },
        { id: 'm2', contextWindow: 65536, max_completion_tokens: 5000 },
        { id: 'm3', contextWindow: 65536, max_tokens: 4000 },
        { id: 'm4', contextWindow: 65536 },
      ],
      'openai',
      'http://127.0.0.1:1234/v1',
      'openai-completions',
    );
    expect(models.map((m) => m.maxTokens)).toEqual([6000, 5000, 4000, 16384]);
  });

  it('createGatewayProvider preserves capped maxTokens for preloaded 16k ChatModelEntry', async () => {
    const provider = await createGatewayProvider(
      'lmstudio',
      'http://127.0.0.1:1234/v1',
      undefined,
      [{ id: 'qwen-text', name: 'Qwen 16K', contextWindow: 16384, maxOutputTokens: 16384 }],
    );
    const models = (provider as unknown as { getModels: () => Array<{ id: string; contextWindow: number; maxTokens: number }> }).getModels();
    const model = models.find((m) => m.id === 'qwen-text');
    expect(model?.contextWindow).toBe(16384);
    expect(model?.maxTokens).toBe(4096);
  });
});
