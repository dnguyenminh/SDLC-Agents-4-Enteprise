/**
 * DEFECT-CHAT16K-03 — Unit tests for buildGatewayModels reading maxOutputTokens
 * and capping maxTokens safely for small context windows (<= 32768).
 */

import { describe, it, expect } from 'vitest';
import {
  buildGatewayModels,
  createGatewayProvider,
  contextWindowOf,
  isLocalEndpoint,
  LOCAL_DEFAULT_CONTEXT_WINDOW,
  GATEWAY_DEFAULT_CONTEXT_WINDOW,
} from '../pi-gateway-provider.js';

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

  describe('Local Endpoint & Context Window Safe Fallback', () => {
    it('isLocalEndpoint identifies local endpoints by providerId or baseUrl', () => {
      expect(isLocalEndpoint('lmstudio')).toBe(true);
      expect(isLocalEndpoint('ollama')).toBe(true);
      expect(isLocalEndpoint('onnx')).toBe(true);
      expect(isLocalEndpoint('lmstudio', 'http://localhost:1234/v1')).toBe(true);
      expect(isLocalEndpoint('ollama', 'http://127.0.0.1:11434/v1')).toBe(true);
      expect(isLocalEndpoint('custom', 'http://localhost:1234/v1')).toBe(true);
      expect(isLocalEndpoint('custom', 'http://0.0.0.0:8000/v1')).toBe(true);
      expect(isLocalEndpoint('custom', 'http://[::1]:8080/v1')).toBe(true);

      // Cloud endpoints
      expect(isLocalEndpoint('openai', 'http://localhost:20128/v1')).toBe(false);
      expect(isLocalEndpoint('openai', 'https://api.openai.com/v1')).toBe(false);
      expect(isLocalEndpoint('anthropic', 'https://api.anthropic.com')).toBe(false);
      expect(isLocalEndpoint('openrouter', 'https://openrouter.ai/api/v1')).toBe(false);
      expect(isLocalEndpoint(undefined, undefined)).toBe(false);
    });

    it('contextWindowOf falls back to 16,384 for local endpoints when reported is undefined or <= 0', () => {
      expect(LOCAL_DEFAULT_CONTEXT_WINDOW).toBe(16384);
      expect(GATEWAY_DEFAULT_CONTEXT_WINDOW).toBe(128000);

      // Local provider (lmstudio, ollama, onnx) with undefined or non-positive reported
      expect(contextWindowOf(undefined, 'lmstudio')).toBe(16384);
      expect(contextWindowOf(0, 'lmstudio')).toBe(16384);
      expect(contextWindowOf(-1, 'ollama')).toBe(16384);
      expect(contextWindowOf(undefined, 'onnx')).toBe(16384);

      // Local baseUrl
      expect(contextWindowOf(undefined, 'openai', 'http://127.0.0.1:1234/v1')).toBe(16384);
      expect(contextWindowOf(undefined, 'custom', 'http://localhost:8080/v1')).toBe(16384);

      // Explicit valid reported context window is respected even on local
      expect(contextWindowOf(32768, 'lmstudio')).toBe(32768);
      expect(contextWindowOf(65536, 'ollama')).toBe(65536);

      // Cloud endpoints fall back to 128,000 (never 16,384)
      expect(contextWindowOf(undefined, 'openai', 'https://api.openai.com/v1')).toBe(128000);
      expect(contextWindowOf(undefined, 'anthropic')).toBe(128000);
      expect(contextWindowOf(undefined, 'openrouter')).toBe(128000);
    });

    it('buildGatewayModels uses local safe fallback 16,384 when model metadata lacks contextWindow', () => {
      const models = buildGatewayModels(
        [{ id: 'local-no-window', name: 'Local No Window' }],
        'lmstudio',
        'http://127.0.0.1:1234/v1',
        'openai-completions',
      );
      expect(models[0].contextWindow).toBe(16384);
      expect(models[0].maxTokens).toBe(4096); // Capped for small context (16384 * 0.25)
    });
  });
});
