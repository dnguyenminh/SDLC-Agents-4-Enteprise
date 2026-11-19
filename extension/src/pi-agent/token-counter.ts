/**
 * SA4E-422 — Provider-selected token counters (16K Doc §4).
 *
 * Priority order:
 *  1. Local runtime providers (llama.cpp / LM Studio / Ollama / ONNX): EXACT
 *     count from `POST {root}/tokenize` (see runtime-tokenizer.ts).
 *  2. Real local subword tokenizer (`countWithTiktoken` — `js-tiktoken` BPE or
 *     `@huggingface/tokenizers` pure-JS SentencePiece): used for hosted
 *     providers (openai, anthropic, google, ...) with ZERO outbound network
 *     calls (no prompt leakage), AND as real fallback when `/tokenize` fails.
 *  3. Heuristic (`chars/3` via `estimateWireTokens` / `HeuristicTokenCounter`):
 *     last-resort safety net ONLY when both `/tokenize` and local tokenizer fail.
 */

import { compressPrompt, estimateWireTokens } from './prompt-compressor';
import { tryRuntimeTokenCount } from './runtime-tokenizer';
import {
  countWithTiktoken,
  getLocalTokenizerBackend,
  isTiktokenAvailable,
  selectTiktokenEncoding,
} from './tiktoken-counter';

export interface TokenCounter {
  readonly id: string;
  /** true = real tokenizer count (runtime endpoint or local subword tokenizer); false = heuristic. */
  readonly exact: boolean;
  /** Documented upper relative error vs the real tokenizer (0 when exact). */
  readonly relativeError: number;
  /** Token count, or null when unavailable (caller falls back). */
  count(text: string): Promise<number | null>;
}

/** Chars-per-token calibration for one provider family (last-resort heuristic). */
export interface HeuristicProfile {
  id: string;
  charsPerToken: number;
  /** Safety margin added on top of the raw estimate (0.1 = +10%). */
  margin: number;
}

export const HEURISTIC_PROFILES: Readonly<Record<string, HeuristicProfile>> = {
  openai: { id: 'heuristic-openai', charsPerToken: 3.5, margin: 0.1 },
  anthropic: { id: 'heuristic-anthropic', charsPerToken: 3.4, margin: 0.1 },
  google: { id: 'heuristic-google', charsPerToken: 3.8, margin: 0.1 },
};
export const DEFAULT_PROFILE: HeuristicProfile = { id: 'heuristic-default', charsPerToken: 3, margin: 0.1 };

const RUNTIME_PROVIDERS: ReadonlySet<string> = new Set(['lmstudio', 'ollama', 'onnx', 'llamacpp', 'llama.cpp']);

export class HeuristicTokenCounter implements TokenCounter {
  readonly exact = false;
  readonly relativeError = 0.25;
  constructor(private readonly profile: HeuristicProfile) {}

  get id(): string {
    return this.profile.id;
  }

  async count(text: string): Promise<number | null> {
    return this.estimate(text);
  }

  /** Sync estimate: ASCII by chars-per-token, non-ASCII 1 token/char, then margin. */
  estimate(text: string): number {
    if (!text) return 0;
    // eslint-disable-next-line no-control-regex -- intentional ASCII range test
    const nonAscii = (text.match(/[^\x00-\x7f]/g) ?? []).length;
    const ascii = text.length - nonAscii;
    const raw = ascii / this.profile.charsPerToken + nonAscii;
    return Math.ceil(raw * (1 + this.profile.margin));
  }
}

export class TiktokenTokenCounter implements TokenCounter {
  readonly exact = true;
  readonly relativeError = 0;
  readonly id: string;
  constructor(private readonly modelId?: string) {
    const backend = getLocalTokenizerBackend();
    this.id = backend === 'js-tiktoken' ? `tiktoken-${selectTiktokenEncoding(modelId)}` : `local-${backend}`;
  }

  async count(text: string): Promise<number | null> {
    if (!text) return 0;
    try {
      return countWithTiktoken(text, this.modelId);
    } catch {
      return null;
    }
  }
}

export class RuntimeEndpointTokenCounter implements TokenCounter {
  readonly id = 'runtime-endpoint';
  readonly exact = true;
  readonly relativeError = 0;
  constructor(
    private readonly baseUrl: string,
    private readonly fetchFn?: typeof fetch,
    private readonly modelId?: string,
  ) {}

  count(text: string): Promise<number | null> {
    return tryRuntimeTokenCount(text, { baseUrl: this.baseUrl, fetchFn: this.fetchFn, modelId: this.modelId });
  }
}

export interface CounterSelection {
  providerId?: string;
  baseUrl?: string;
  modelId?: string;
  fetchFn?: typeof fetch;
}

function isRuntimeProvider(providerId?: string): boolean {
  const id = providerId?.toLowerCase();
  return id === undefined || RUNTIME_PROVIDERS.has(id);
}

/** Choose the primary counter: local `/tokenize` → real local tokenizer → heuristic. */
export function selectTokenCounter(sel: CounterSelection): TokenCounter {
  if (isRuntimeProvider(sel.providerId) && sel.baseUrl) {
    return new RuntimeEndpointTokenCounter(sel.baseUrl, sel.fetchFn, sel.modelId);
  }
  if (isTiktokenAvailable()) {
    return new TiktokenTokenCounter(sel.modelId);
  }
  const id = sel.providerId?.toLowerCase();
  return new HeuristicTokenCounter((id && HEURISTIC_PROFILES[id]) || DEFAULT_PROFILE);
}

function tryCountLocal(text: string, modelId?: string): number | undefined {
  if (!isTiktokenAvailable()) return undefined;
  try {
    return countWithTiktoken(text, modelId);
  } catch {
    return undefined;
  }
}

/**
 * Counts tokens following the SA4E-422 priority chain:
 *  1. Local runtime `/tokenize` (for local runtime providers with `baseUrl`).
 *  2. Real local subword tokenizer (`countWithTiktoken`).
 *  3. Conservative `chars/3` heuristic (`estimateWireTokens`) only if both fail.
 */
export async function countTokensForProvider(sel: CounterSelection, text: string): Promise<number> {
  if (!text) return 0;
  if (isRuntimeProvider(sel.providerId) && sel.baseUrl) {
    const n = await tryRuntimeTokenCount(text, { baseUrl: sel.baseUrl, fetchFn: sel.fetchFn, modelId: sel.modelId });
    if (n !== null) return n;
  }
  return tryCountLocal(text, sel.modelId) ?? estimateWireTokens(text);
}

/**
 * Static-context count for the session gate:
 *  - Local runtime with `baseUrl`: tries `POST {root}/tokenize` first, then falls
 *    back to real local tokenizer (`countWithTiktoken`) if `/tokenize` is down.
 *  - Hosted providers: uses real local tokenizer directly (zero network calls).
 *  - Returns `undefined` ONLY if neither real tokenizer succeeds (gate falls back to `chars/3`).
 */
export async function measureStaticTokensForProvider(
  sel: CounterSelection,
  files: ReadonlyArray<{ content: string }>,
  workspacePrompt: string,
  opts?: { compress?: boolean },
): Promise<number | undefined> {
  if (files.length === 0) return undefined;
  const parts = files.map((f) => (opts?.compress ? compressPrompt(f.content) : f.content));
  const text = `${parts.join('\n')}\n${workspacePrompt}`;
  if (isRuntimeProvider(sel.providerId) && sel.baseUrl) {
    const n = await tryRuntimeTokenCount(text, { baseUrl: sel.baseUrl, fetchFn: sel.fetchFn, modelId: sel.modelId });
    if (n !== null) return n;
  }
  return tryCountLocal(text, sel.modelId);
}
