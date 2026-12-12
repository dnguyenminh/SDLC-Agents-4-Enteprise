/**
 * SA4E-445 VÒNG 6.2 (TA fix F3 + F4 + F5) — THE REASONING-OFF FLAG NEVER
 * LEAVES THE MACHINE + THE RETRY IS NARROW + THE TOOLS PATH HONOURS THE FLAG.
 *
 * THE DEFECTS THEY FIX:
 *   - F3 — the flag was attached whenever the base URL was NOT the default
 *     OpenAI one ⇒ EVERY cloud with its own base URL (Groq, OpenRouter, …)
 *     received `chat_template_kwargs` (a field it does not know ⇒ a 400);
 *   - F4 — the retry covered EVERY 4xx ⇒ a 401 (a wrong key) and a 429 (a
 *     rate limit) were retried for nothing (the answer is the same);
 *   - F5 — `chatWithTools` built its own body ⇒ the flag was a NO-OP there.
 *
 * THE RULES THIS SUITE PINS
 *   F3-1  — a LOOPBACK server receives `chat_template_kwargs.enable_thinking=false`;
 *   F3-2  — the GROQ cloud NEVER receives the field;
 *   F3-3  — the OPENROUTER cloud NEVER receives the field;
 *   F3-4  — the LOCAL predicate knows the LAN hosts (RFC1918 / `*.local` / a
 *           bare name) and rejects the public ones;
 *   F4-1  — a 400 retries ONCE without the field;
 *   F4-2  — a 401 is NEVER retried;
 *   F4-3  — a 429 is NEVER retried;
 *   F5-1  — the LOCAL server receives the field on the tools path too;
 *   F5-2  — a CLOUD never receives the field on the tools path.
 *
 * (The helpers are test-LOCAL: the sibling suite
 * `openai-provider.disable-thinking.test.ts` must NOT be modified.)
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { OpenAIProvider } from '../openai-provider';
import { isLocalLlmHost } from '../openai-local-host';

const LOCAL_BASE = 'http://127.0.0.1:1234/v1';
const GROQ_BASE = 'https://api.groq.com/openai/v1';
const OPENROUTER_BASE = 'https://openrouter.ai/api/v1';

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

/** The answer of a chat call (the content is enough). */
const OK_BODY = { choices: [{ message: { content: 'ok' } }] };

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('SA4E-445 Vòng 6.2 (TA fix F3) — the flag never leaves the machine', () => {
  it('(F3-1) a LOOPBACK server receives chat_template_kwargs', async () => {
    const fetchMock = stubFetch(async () => jsonResponse(OK_BODY));
    const provider = new OpenAIProvider(() => Promise.resolve(''), LOCAL_BASE, 'qwen-text');
    await provider.chat([{ role: 'user', content: 'hi' }], { disableThinking: true });
    expect(bodyOf(fetchMock.mock.calls[0]![1])).toHaveProperty('chat_template_kwargs');
  });

  it('(F3-2) the GROQ cloud NEVER receives the field', async () => {
    const fetchMock = stubFetch(async () => jsonResponse(OK_BODY));
    const provider = new OpenAIProvider(() => Promise.resolve('k'), GROQ_BASE);
    await provider.chat([{ role: 'user', content: 'hi' }], { disableThinking: true });
    expect(bodyOf(fetchMock.mock.calls[0]![1])).not.toHaveProperty('chat_template_kwargs');
  });

  it('(F3-3) the OPENROUTER cloud NEVER receives the field', async () => {
    const fetchMock = stubFetch(async () => jsonResponse(OK_BODY));
    const provider = new OpenAIProvider(() => Promise.resolve('k'), OPENROUTER_BASE);
    await provider.chat([{ role: 'user', content: 'hi' }], { disableThinking: true });
    expect(bodyOf(fetchMock.mock.calls[0]![1])).not.toHaveProperty('chat_template_kwargs');
  });

  it('(F3-4) the LOCAL predicate knows the LAN hosts and rejects the public ones', () => {
    expect(isLocalLlmHost('127.0.0.1')).toBe(true);
    expect(isLocalLlmHost('localhost')).toBe(true);
    expect(isLocalLlmHost('192.168.1.50')).toBe(true);
    expect(isLocalLlmHost('10.0.0.5')).toBe(true);
    expect(isLocalLlmHost('172.16.3.4')).toBe(true);
    expect(isLocalLlmHost('172.32.3.4')).toBe(false);
    expect(isLocalLlmHost('mymachine.local')).toBe(true);
    expect(isLocalLlmHost('mymachine')).toBe(true);
    expect(isLocalLlmHost('api.groq.com')).toBe(false);
    expect(isLocalLlmHost('openrouter.ai')).toBe(false);
  });
});

describe('SA4E-445 Vòng 6.2 (TA fix F4) — the retry is NARROW', () => {
  it('(F4-1) a 400 retries ONCE without the field', async () => {
    const fetchMock = stubFetch(async (_url: string, init: { body?: string }) => {
      if (bodyOf(init).chat_template_kwargs) return jsonResponse({ error: 'unknown field' }, 400);
      return jsonResponse(OK_BODY);
    });
    const provider = new OpenAIProvider(() => Promise.resolve(''), LOCAL_BASE, 'qwen-text');
    await expect(provider.chat([{ role: 'user', content: 'hi' }], { disableThinking: true })).resolves.toBe('ok');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('(F4-2) a 401 is NEVER retried (a wrong key would fail again)', async () => {
    const fetchMock = stubFetch(async () => jsonResponse({ error: 'unauthorized' }, 401));
    const provider = new OpenAIProvider(() => Promise.resolve(''), LOCAL_BASE, 'qwen-text');
    await expect(provider.chat([{ role: 'user', content: 'hi' }], { disableThinking: true }))
      .rejects.toThrow('OpenAI API error 401');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('(F4-3) a 429 is NEVER retried (a rate limit would fail again)', async () => {
    const fetchMock = stubFetch(async () => jsonResponse({ error: 'rate limited' }, 429));
    const provider = new OpenAIProvider(() => Promise.resolve(''), LOCAL_BASE, 'qwen-text');
    await expect(provider.chat([{ role: 'user', content: 'hi' }], { disableThinking: true }))
      .rejects.toThrow('OpenAI API error 429');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('SA4E-445 Vòng 6.2 (TA fix F5) — the tools path honours the flag', () => {
  it('(F5-1) a LOCAL server receives the field on chatWithTools', async () => {
    const fetchMock = stubFetch(async () => jsonResponse(OK_BODY));
    const provider = new OpenAIProvider(() => Promise.resolve(''), LOCAL_BASE, 'qwen-text');
    await provider.chatWithTools([{ role: 'user', content: 'hi' }], [], { disableThinking: true });
    expect(bodyOf(fetchMock.mock.calls[0]![1])).toHaveProperty('chat_template_kwargs');
  });

  it('(F5-2) a CLOUD never receives the field on chatWithTools', async () => {
    const fetchMock = stubFetch(async () => jsonResponse(OK_BODY));
    const provider = new OpenAIProvider(() => Promise.resolve('k'), GROQ_BASE);
    await provider.chatWithTools([{ role: 'user', content: 'hi' }], [], { disableThinking: true });
    expect(bodyOf(fetchMock.mock.calls[0]![1])).not.toHaveProperty('chat_template_kwargs');
  });
});
