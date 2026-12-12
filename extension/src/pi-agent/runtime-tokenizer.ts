/**
 * SA4E-422 — Runtime tokenizer (16K Doc §4: "use the actual tokenizer of the
 * selected model — tiktoken/runtime endpoint", NOT a char heuristic alone).
 *
 * For local models served by llama.cpp (the qwen path), the server exposes
 * `POST {root}/tokenize` (root = baseUrl WITHOUT a trailing /v1; verified against a real
 * llama-server, see documents/SA4E-411/evidence/llamacpp-tokenize-probe.md) which tokenizes with the EXACT model tokenizer.
 * This module wires that endpoint into the budget path; every failure mode
 * (no baseUrl, network error, HTTP error, bad payload, timeout) fails open to
 * `null` so callers keep the existing conservative estimate (SA4E-369
 * `estimateWireTokens` + 8% margin) — a broken endpoint must never block a turn.
 */

import { logger } from '../logger';

export interface RuntimeTokenizeOptions {
  /** Provider base URL, e.g. http://127.0.0.1:8080/v1 → http://127.0.0.1:8080/tokenize is derived. */
  baseUrl: string;
  /** Optional model id sent as `model` (required by llama-server multi-model router mode). */
  modelId?: string;
  /** Injected for tests; defaults to global fetch. */
  fetchFn?: typeof fetch;
  /** Hard timeout — the gate must not stall session creation. */
  timeoutMs?: number;
}

export const DEFAULT_TIMEOUT_MS = 5000;

/**
 * llama-server serves `/tokenize` at the server ROOT; the OpenAI-compatible
 * `/v1` prefix only covers chat/completions/embeddings (`/v1/tokenize` = 404,
 * measured on a real server). Provider baseUrls usually end in `/v1`.
 */
export function tokenizeUrl(baseUrl: string): string {
  const root = baseUrl.replace(/\/+$/, '').replace(/\/v1$/i, '');
  return `${root}/tokenize`;
}

/** Fail-open is silent for callers, so tell operators ONCE per endpoint that estimates are in force. */
const warnedUrls = new Set<string>();
function warnFailOpenOnce(url: string, reason: string): void {
  if (warnedUrls.has(url)) return;
  warnedUrls.add(url);
  logger.warn('PI_RUNTIME_TOKENIZE_FALLBACK_TO_ESTIMATE', { url, reason });
}
/** llama.cpp returns { tokens: number[] }; accept { count } from other servers. */
function extractCount(payload: unknown): number | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const p = payload as { tokens?: unknown; count?: unknown };
  if (Array.isArray(p.tokens)) return p.tokens.length;
  if (typeof p.count === 'number' && Number.isFinite(p.count)) return p.count;
  return null;
}

/**
 * Tokenize `text` with the model's real tokenizer via the runtime endpoint.
 * Returns the exact token count, or `null` when unavailable (fail-open).
 */
export async function tryRuntimeTokenCount(
  text: string,
  opts: RuntimeTokenizeOptions,
): Promise<number | null> {
  if (!text || !opts.baseUrl) return null;
  const fetchFn = opts.fetchFn ?? fetch;
  const url = tokenizeUrl(opts.baseUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  try {
    const payload = opts.modelId ? { content: text, model: opts.modelId } : { content: text };
    const res = await fetchFn(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!res.ok) {
      warnFailOpenOnce(url, `HTTP ${res.status}`);
      return null;
    }
    const count = extractCount(await res.json());
    if (count === null) warnFailOpenOnce(url, 'unrecognised payload');
    return count;
  } catch (err) {
    warnFailOpenOnce(url, (err as Error).message);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Measure the static session context (context files + workspace prompt) with
 * the runtime tokenizer. `undefined` → caller falls back to estimates.
 */
export async function measureRuntimeStaticTokens(
  baseUrl: string | undefined,
  files: ReadonlyArray<{ content: string }>,
  workspacePrompt: string,
  fetchFn?: typeof fetch,
  modelId?: string,
): Promise<number | undefined> {
  if (!baseUrl || files.length === 0) return undefined;
  const text = `${files.map((f) => f.content).join('\n')}\n${workspacePrompt}`;
  const count = await tryRuntimeTokenCount(text, { baseUrl, fetchFn, modelId });
  return count ?? undefined;
}

/** TDD §4.6 contract. Rejects (never returns a guess) when the runtime cannot count. */
export interface RuntimeTokenizer {
  countTokens(text: string): Promise<number>;
}

export class RuntimeTokenizerUnavailableError extends Error {
  constructor(url: string) {
    super(`RUNTIME_TOKENIZER_UNAVAILABLE: ${url}`);
  }
}

/** Adapter exposing the fail-open probe as the TDD §4.6 `RuntimeTokenizer`. */
export function createRuntimeTokenizer(baseUrl: string, fetchFn?: typeof fetch): RuntimeTokenizer {
  return {
    async countTokens(text: string): Promise<number> {
      const n = await tryRuntimeTokenCount(text, { baseUrl, fetchFn });
      if (n === null) throw new RuntimeTokenizerUnavailableError(tokenizeUrl(baseUrl));
      return n;
    },
  };
}

/**
 * Scope limit (AC-17 / FSD §3.8): ONLY the static context (context files +
 * workspace prompt) is counted by the real tokenizer. System prompt, tool
 * schemas (`loadout.schemaTokens`), history and the user message still use
 * the SA4E-369 estimate (+8% margin). Tool-schema counting needs the final
 * serialized tool definitions, which the SDK assembles after the gate runs.
 */
export const RUNTIME_COUNTED_SCOPE = 'static-context' as const;