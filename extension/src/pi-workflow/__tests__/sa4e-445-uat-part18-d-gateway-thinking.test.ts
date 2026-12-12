/**
 * SA4E-445 lane D — JJ22 (P0): local gateway models must be registered with
 * `reasoning: true` + `compat.thinkingFormat` so pi-ai sends a per-request
 * thinking toggle (`chat_template_kwargs.enable_thinking`) to local servers
 * (llama-server etc.). Remote providers must stay untouched.
 */
import { describe, it, expect } from 'vitest';
import { buildGatewayModels } from '../pi-gateway-provider.js';

const ENTRIES = [{ id: 'qwen-text', name: 'qwen-text' }];

describe('JJ22 — buildGatewayModels thinking registration', () => {
  it('local provider id (lmstudio) ⇒ reasoning: true + compat.thinkingFormat + enable_thinking kwarg', () => {
    // STC: JJ22 AC1 — provider local ⇒ model có reasoning: true + compat.thinkingFormat
    const models = buildGatewayModels(ENTRIES, 'lmstudio', 'http://127.0.0.1:1234/v1', 'openai-completions');
    expect(models[0].reasoning).toBe(true);
    expect(models[0].compat?.thinkingFormat).toBe('chat-template');
    expect(models[0].compat?.chatTemplateKwargs).toEqual({ enable_thinking: { $var: 'thinking.enabled' } });
  });

  it('local detected by baseUrl (custom provider on localhost:1234) is also local', () => {
    const models = buildGatewayModels(ENTRIES, 'custom', 'http://localhost:1234/v1', 'openai-completions');
    expect(models[0].reasoning).toBe(true);
    expect(models[0].compat).toBeDefined();
  });

  it('remote provider (openrouter cloud gateway) keeps reasoning: false and NO compat', () => {
    // STC: JJ22 AC1 — provider remote giữ nguyên reasoning: false, không có compat.thinkingFormat
    const models = buildGatewayModels(ENTRIES, 'openrouter', 'https://openrouter.ai/api/v1', 'openai-completions');
    expect(models[0].reasoning).toBe(false);
    expect(models[0].compat).toBeUndefined();
  });

  it('ollama/onnx local provider ids are also flagged', () => {
    for (const pid of ['ollama', 'onnx']) {
      const models = buildGatewayModels(ENTRIES, pid, 'http://127.0.0.1:11434/v1', 'openai-completions');
      expect(models[0].reasoning).toBe(true);
      expect(models[0].compat?.thinkingFormat).toBe('chat-template');
    }
  });
});
