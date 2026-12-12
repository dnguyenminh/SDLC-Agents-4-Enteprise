/**
 * SA4E-445 VÒNG 6.2 (HM0) — THE REASONING-OFF TOGGLE OF A LOCAL SERVER.
 *
 * THE DEFECT IT FIXES (measured by the SM on the live run): the local
 * `qwen-text` model answered the digest call with an EMPTY body — the whole
 * output budget went into the hidden `<think>` reasoning ⇒ every compaction
 * fell back to the deterministic heuristic (RUN-LOG #43/#44) and the worker
 * never carried a model-written digest.
 *
 * THE LIVE EVIDENCE (SM, `http://127.0.0.1:1234/v1`, model `qwen-text`):
 *   thinking ON  + `max_tokens=64`  ⇒ http 200, finish=length, contentLen=0,
 *                                     reasoningLen=303, 3.070 ms;
 *   thinking OFF + `max_tokens=64`  ⇒ http 200, finish=stop,  contentLen=37,
 *                                     reasoningLen=0,    379 ms (8× faster);
 *   thinking OFF + `max_tokens=1024` ⇒ http 200, finish=stop,  contentLen=239.
 *
 * THE RULES THIS SUITE PINS
 *   HM0-1 — a LOCAL server receives `chat_template_kwargs.enable_thinking=false`;
 *   HM0-2 — the CLOUD OpenAI API NEVER receives the unknown field;
 *   HM0-3 — the flag is absent when the caller did not ask for it;
 *   HM0-4 — a 4xx retries ONCE without the field (the local server that does
 *           not know it must still work);
 *   HM0-5 — a 5xx is NEVER retried;
 *   HM0-6 — a network error is NEVER retried;
 *   HM0-7 — the digest + the fold ask the model for reasoning OFF;
 *   HM0-8 — the digest stays FAIL-OPEN (an LLM error ⇒ the heuristic).
 *
 * MUTATION PROOF: revert HM0 ⇒ this suite FAILS
 * (`documents/SA4E-445/evidence/tier1/mutation-proof-preuat-vong62-hm1-hm2-compaction.mjs`).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { OpenAIProvider } from '../openai-provider';
import { summarizeWithLlm } from '../../../pi-workflow/peer/worker-compaction-llm';
import type { CompactionLlm } from '../../../pi-workflow/peer/worker-compaction-llm';

const LOCAL_BASE = 'http://127.0.0.1:1234/v1';
const LOCAL_CHAT = `${LOCAL_BASE}/chat/completions`;

/** A JSON answer of the chat-completions endpoint. */
function jsonResponse(body: unknown, status = 200): unknown {
  return {
    ok: status >= 200 && status < 400,
    status,
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(JSON.stringify(body)),
  };
}

/** The stub of `fetch` (the bodies of the calls are recorded). */
function stubFetch(impl: (url: string, init: { body?: string }) => unknown): ReturnType<typeof vi.fn> {
  const mock = vi.fn(async (url: string, init: { body?: string }) => impl(url, init));
  vi.stubGlobal('fetch', mock);
  return mock;
}

/** The body of ONE recorded fetch call (the init of the call). */
function bodyOf(init: { body?: string }): Record<string, unknown> {
  return JSON.parse(init.body ?? '{}') as Record<string, unknown>;
}

beforeEach(() => {
  vi.spyOn(AbortSignal, 'timeout').mockReturnValue(undefined as unknown as AbortSignal);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('SA4E-445 Vòng 6.2 (HM0) — the reasoning-off toggle', () => {
  it('(HM0-1) a LOCAL server receives chat_template_kwargs.enable_thinking=false', async () => {
    const fetchMock = stubFetch(async () => jsonResponse({ choices: [{ message: { content: 'ok' } }] }));
    const provider = new OpenAIProvider(() => Promise.resolve(''), LOCAL_BASE, 'qwen-text');
    await provider.chat([{ role: 'user', content: 'hi' }], { disableThinking: true });
    expect(bodyOf(fetchMock.mock.calls[0]![1])).toMatchObject({
      chat_template_kwargs: { enable_thinking: false },
    });
  });

  it('(HM0-2) the CLOUD API NEVER receives the unknown field', async () => {
    const fetchMock = stubFetch(async () => jsonResponse({ choices: [{ message: { content: 'ok' } }] }));
    const provider = new OpenAIProvider(() => Promise.resolve('k'));
    await provider.chat([{ role: 'user', content: 'hi' }], { disableThinking: true });
    expect(bodyOf(fetchMock.mock.calls[0]![1])).not.toHaveProperty('chat_template_kwargs');
  });

  it('(HM0-3) the flag is absent when the caller did not ask for it', async () => {
    const fetchMock = stubFetch(async () => jsonResponse({ choices: [{ message: { content: 'ok' } }] }));
    const provider = new OpenAIProvider(() => Promise.resolve(''), LOCAL_BASE, 'qwen-text');
    await provider.chat([{ role: 'user', content: 'hi' }]);
    expect(bodyOf(fetchMock.mock.calls[0]![1])).not.toHaveProperty('chat_template_kwargs');
  });

  it('(HM0-4) a 4xx retries ONCE without the field', async () => {
    const fetchMock = stubFetch(async (_url: string, init: { body?: string }) => {
      const body = bodyOf(init);
      if (body.chat_template_kwargs) return jsonResponse({ error: 'unknown field' }, 400);
      return jsonResponse({ choices: [{ message: { content: 'ok' } }] });
    });
    const provider = new OpenAIProvider(() => Promise.resolve(''), LOCAL_BASE, 'qwen-text');
    await expect(provider.chat([{ role: 'user', content: 'hi' }], { disableThinking: true })).resolves.toBe('ok');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(bodyOf(fetchMock.mock.calls[0]![1])).toHaveProperty('chat_template_kwargs');
    expect(bodyOf(fetchMock.mock.calls[1]![1])).not.toHaveProperty('chat_template_kwargs');
  });

  it('(HM0-5) a 5xx is NEVER retried', async () => {
    const fetchMock = stubFetch(async () => jsonResponse({ error: 'boom' }, 500));
    const provider = new OpenAIProvider(() => Promise.resolve(''), LOCAL_BASE, 'qwen-text');
    await expect(provider.chat([{ role: 'user', content: 'hi' }], { disableThinking: true }))
      .rejects.toThrow('OpenAI API error 500');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('(HM0-6) a network error is NEVER retried', async () => {
    const fetchMock = stubFetch(async () => { throw new Error('ECONNREFUSED'); });
    const provider = new OpenAIProvider(() => Promise.resolve(''), LOCAL_BASE, 'qwen-text');
    await expect(provider.chat([{ role: 'user', content: 'hi' }], { disableThinking: true }))
      .rejects.toThrow('ECONNREFUSED');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('SA4E-445 Vòng 6.2 (HM0) — the digest asks for reasoning OFF', () => {
  it('(HM0-7) the digest call carries disableThinking=true', async () => {
    const chat = vi.fn(async () => 'DECISIONS:\n- a conclusion\nIMPORTANT CONTEXT:\n- a fact');
    const llm: CompactionLlm = { chat };
    await summarizeWithLlm(llm, { thinking: 'the reasoning of the worker' });
    expect(chat).toHaveBeenCalledTimes(1);
    expect(chat.mock.calls[0]![1]).toMatchObject({ disableThinking: true });
  });

  it('(HM0-8) the digest stays FAIL-OPEN (an LLM error ⇒ undefined)', async () => {
    const llm: CompactionLlm = { chat: vi.fn(async () => { throw new Error('llm down'); }) };
    await expect(summarizeWithLlm(llm, { thinking: 'the reasoning of the worker' })).resolves.toBeUndefined();
  });
});
