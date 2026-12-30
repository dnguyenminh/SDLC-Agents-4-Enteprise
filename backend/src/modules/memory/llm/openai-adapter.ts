/**
 * OpenAI-compatible adapter — works for OpenAI, Azure, vLLM, LM Studio, etc.
 */

import type { LLMAdapter, LLMConfig, LLMMessage, LLMResponse } from './types.js';
import { buildProviderHttpError } from './error-classifier.js';

/** SA4E-473: a message with images becomes OpenAI content parts (text + image_url data URLs). */
export function toOpenAiMessage(m: LLMMessage): Record<string, unknown> {
  if (!m.images?.length) return { role: m.role, content: m.content };
  const mime = m.imageMediaType ?? 'image/png';
  const parts = [{ type: 'text', text: m.content }, ...m.images.map((b64) => ({ type: 'image_url', image_url: { url: `data:${mime};base64,${b64}` } }))];
  return { role: m.role, content: parts };
}

export class OpenAIAdapter implements LLMAdapter {
  async complete(messages: LLMMessage[], config: LLMConfig): Promise<LLMResponse> {
    const base = config.baseUrl.replace(/\/+$/, '');
    const url = `${base}/chat/completions`;
    const body: Record<string, any> = {
      model: config.model,
      messages: messages.map(toOpenAiMessage),
      temperature: config.temperature ?? 0.3,
      max_tokens: config.maxTokens ?? 500,
      chat_template_kwargs: { enable_thinking: false },
    };

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (config.apiKey) headers['Authorization'] = `Bearer ${config.apiKey}`;

    const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
    // SA4E-338 S3 (D-SEC-07): redaction at construct — never throw the raw provider body.
    if (!res.ok) throw buildProviderHttpError('OpenAI', res.status, await res.text());
    const data = await res.json() as any;

    const msg = data.choices?.[0]?.message;
    const content = msg?.content || msg?.reasoning_content || '';

    return {
      content,
      model: config.model,
      provider: config.provider,
      tokensUsed: data.usage?.total_tokens,
    };
  }

  async isAvailable(config: LLMConfig): Promise<boolean> {
    try {
      const headers: Record<string, string> = {};
      if (config.apiKey) headers['Authorization'] = `Bearer ${config.apiKey}`;
      const base = config.baseUrl.replace(/\/+$/, '');
      const res = await fetch(`${base}/models`, { headers, signal: AbortSignal.timeout(3000) });
      return res.ok;
    } catch { return false; }
  }
}
