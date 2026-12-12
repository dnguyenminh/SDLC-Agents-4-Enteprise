/**
 * SA4E-450 — the LIVE E2E PREFLIGHT probe must read the SERVED context window.
 *
 * THE MEASURED DEFECT THIS SUITE PINS:
 *   the live llama.cpp router (http://127.0.0.1:1235/v1, model `qwen-text`)
 *   reports `context_length` = 262144 (the TRAIN window = `n_ctx_train`) while
 *   `meta.n_ctx` = 16384 (the per-slot SERVED limit — the exact value its own
 *   HTTP 400 quotes: "exceeds the available context size (16384 tokens)").
 *   `scripts/uat/live-e2e-probe.mjs::contextWindowOf` read `context_length`
 *   FIRST ⇒ the preflight printed nCtx=262144 ⇒ the gate planned a prompt the
 *   runtime CANNOT serve.
 *
 * The extension already had the right chain
 * (`extension/src/mcp/providers/openai-model-detect.ts::extractModelContextWindow`
 * + `extension/src/chat-panel/chat-models-gateway.ts::gatewayContextWindow`):
 *   loaded_context_length > max_context_length > meta.n_ctx > context_length
 *   > max_model_len > the `--ctx-size` launch arg (the whole KV pool).
 * The preflight probe MUST use the SAME chain — no hardcoded 16384.
 *
 * MUTATION PROOF: move `meta.n_ctx` back behind `context_length` ⇒ (AC-1) and
 * (AC-10) FAIL.
 */
import { describe, expect, it } from 'vitest';
import { contextWindowOf, parseModelEntries } from '../../../../scripts/uat/live-e2e-probe.mjs';
import { extractModelContextWindow } from '../../mcp/providers/openai-model-detect';

/** The llama.cpp /v1/models payload of the live qwen-text server. */
const LLAMA_CPP = {
  id: 'qwen-text',
  context_length: 262144,
  meta: { n_ctx: 16384, n_ctx_train: 262144 },
  status: { value: 'loaded', args: ['--ctx-size', '65536', '--kv-unified-per-slot', '16384'] },
};

/** A payload carrying EVERY window signal at once (the priority chain). */
const ALL_SIGNALS = {
  id: 'qwen-text',
  loaded_context_length: 8192,
  max_context_length: 32768,
  meta: { n_ctx: 16384 },
  context_length: 262144,
  max_model_len: 4096,
  status: { value: 'loaded', args: ['--ctx-size=65536'] },
};

describe('SA4E-450 — the preflight probe reads the SERVED window (meta.n_ctx)', () => {
  it('(AC-1) the llama.cpp served window (meta.n_ctx) wins over context_length (n_ctx_train)', () => {
    expect(contextWindowOf(LLAMA_CPP)).toBe(16384);
  });

  it('(AC-2) the LM Studio loaded_context_length still wins', () => {
    expect(contextWindowOf({ id: 'lm', loaded_context_length: 8192, max_context_length: 32768, meta: { n_ctx: 4096 }, context_length: 262144 })).toBe(8192);
  });

  it('(AC-3) the LM Studio max_context_length wins when loaded_context_length is absent', () => {
    expect(contextWindowOf({ id: 'lm', max_context_length: 32768, meta: { n_ctx: 4096 }, context_length: 262144 })).toBe(32768);
  });

  it('(AC-4) a lone context_length (vLLM / OpenRouter) is still returned', () => {
    expect(contextWindowOf({ id: 'vllm', context_length: 32768 })).toBe(32768);
  });

  it('(AC-5) a lone max_model_len (Ollama / some gateways) is still returned', () => {
    expect(contextWindowOf({ id: 'ollama', max_model_len: 4096 })).toBe(4096);
  });

  it('(AC-6) the --ctx-size launch arg is the LAST fallback (both spellings)', () => {
    expect(contextWindowOf({ id: 'q', status: { args: ['--ctx-size', '65536'] } })).toBe(65536);
    expect(contextWindowOf({ id: 'q', status: { args: ['--ctx-size=32768'] } })).toBe(32768);
  });

  it('(AC-7) the launch arg NEVER beats meta.n_ctx', () => {
    expect(contextWindowOf({ id: 'q', meta: { n_ctx: 16384 }, context_length: 262144, status: { args: ['--ctx-size', '65536'] } })).toBe(16384);
  });

  it('(AC-8) a payload without any window signal stays undefined', () => {
    expect(contextWindowOf({ id: 'bare' })).toBeUndefined();
  });

  it('(AC-9) the preflight reads the served window of the model list', () => {
    const entries = parseModelEntries({ data: [LLAMA_CPP] });
    expect(entries[0].nCtx).toBe(16384);
    expect(entries[0].loaded).toBe(true);
  });
});

describe('SA4E-450 — the preflight chain is IDENTICAL to the extension chain', () => {
  it('(AC-10) every payload resolves to the SAME window in the probe and the extension', () => {
    const payloads = [
      LLAMA_CPP,
      ALL_SIGNALS,
      { id: 'lm', loaded_context_length: 8192 },
      { id: 'vllm', context_length: 32768 },
      { id: 'ollama', max_model_len: 4096 },
      { id: 'q', status: { args: ['--ctx-size', '65536'] } },
      { id: 'q', status: { args: ['--ctx-size=32768'] } },
      { id: 'bare' },
    ];
    for (const payload of payloads) {
      expect(contextWindowOf(payload)).toBe(extractModelContextWindow(payload));
    }
  });
});

describe('SA4E-450 (TA F4) — the --ctx-size parsing is IDENTICAL to the extension', () => {
  it('(AC-11) the launch arg is parsed exactly like the extension (parseInt, first valid)', () => {
    const cases = [
      ['--ctx-size', '--foo', '--ctx-size=131072'],
      ['--ctx-size=65536abc'],
      ['--ctx-size-foo=99'],
      ['--ctx-size', '65536'],
      ['--ctx-size=32768'],
    ];
    for (const args of cases) {
      const payload = { id: 'q', status: { args } };
      expect(contextWindowOf(payload)).toBe(extractModelContextWindow(payload));
    }
    // an invalid value is SKIPPED — the scan continues to the next valid one
    expect(contextWindowOf({ id: 'q', status: { args: ['--ctx-size', '--foo', '--ctx-size=131072'] } })).toBe(131072);
    // `parseInt` semantics: `65536abc` ⇒ 65536
    expect(contextWindowOf({ id: 'q', status: { args: ['--ctx-size=65536abc'] } })).toBe(65536);
    // the flag must be EXACT: `--ctx-size-foo=99` is not the flag
    expect(contextWindowOf({ id: 'q', status: { args: ['--ctx-size-foo=99'] } })).toBeUndefined();
  });
});
