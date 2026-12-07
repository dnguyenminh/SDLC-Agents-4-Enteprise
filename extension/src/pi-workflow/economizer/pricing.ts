/**
 * Cache-aware effective-cost weighting (SA4E-445 B0).
 *
 * Port of TokenEconomizer `tokeneconomizer/pricing.py`. `tokens_total` counts every
 * token at full weight, but in an agent loop the conversation is re-sent every turn,
 * so most of it is cache-re-read context the provider bills at a fraction of fresh
 * input. `effectiveTokens()` reweights a usage breakdown into fresh-input-token
 * EQUIVALENTS using real price ratios, so a cost comparison reflects real spend.
 *
 * Two deliberate adaptations to this codebase:
 *  1. Price ratios are resolved from the LIVE model cost table (`model.cost`, USD per
 *     token) whenever the provider exposes one, and only then from the static
 *     snapshot below. TokenEconomizer hard-fails on an unpriced model; an extension
 *     must not break a live session, so `resolvePricing` degrades to a family
 *     default and finally to a neutral curve, recording which one it used.
 *  2. The snapshot covers the provider families this extension can drive
 *     (Anthropic / OpenAI / Google / local). Other families fall back to the
 *     family default instead of a hard failure.
 */
import type { PricingWeights, ResolvedPricing, TokenUsage } from './models.js';

/** Neutral curve — input 1, cache read 0.1, cache write 1.25, output 5 (Anthropic-like). */
export const NEUTRAL_WEIGHTS: PricingWeights = {
  input: 1,
  cacheRead: 0.1,
  cacheWrite: 1.25,
  cacheWrite1h: 2,
  output: 5,
};

/**
 * Static price-ratio snapshot (fresh-input-token equivalents; input := 1).
 * Ratios = price / input price. Kept small on purpose: the live model cost table
 * wins whenever it is populated, so this is the fallback for gateways that report
 * no cost at all (our gateway provider reports zeros).
 */
export const MODEL_WEIGHTS: Readonly<Record<string, PricingWeights>> = {
  'claude-haiku-4-5': { ...NEUTRAL_WEIGHTS },
  'claude-opus-4-6': { ...NEUTRAL_WEIGHTS },
  'claude-opus-4-7': { ...NEUTRAL_WEIGHTS },
  'claude-opus-4-8': { ...NEUTRAL_WEIGHTS },
  'claude-opus-5': { ...NEUTRAL_WEIGHTS },
  'claude-sonnet-4-5': { ...NEUTRAL_WEIGHTS },
  'claude-sonnet-4-6': { ...NEUTRAL_WEIGHTS },
  'claude-sonnet-5': { ...NEUTRAL_WEIGHTS },
  'gpt-4o': { input: 1, cacheRead: 0.5, cacheWrite: 1, cacheWrite1h: 1, output: 3 },
  'gpt-4o-mini': { input: 1, cacheRead: 0.5, cacheWrite: 1, cacheWrite1h: 1, output: 4 },
  'gpt-5': { input: 1, cacheRead: 0.1, cacheWrite: 1, cacheWrite1h: 1, output: 8 },
  'gpt-5-codex': { input: 1, cacheRead: 0.1, cacheWrite: 1, cacheWrite1h: 1, output: 8 },
  'gpt-5.1': { input: 1, cacheRead: 0.1, cacheWrite: 1, cacheWrite1h: 1, output: 8 },
  'gpt-5.1-codex': { input: 1, cacheRead: 0.1, cacheWrite: 1, cacheWrite1h: 1, output: 8 },
  'gpt-5.3-codex': { input: 1, cacheRead: 0.0971, cacheWrite: 0, cacheWrite1h: 0, output: 8 },
  'gpt-5.4': { input: 1, cacheRead: 0.1, cacheWrite: 0, cacheWrite1h: 0, output: 6 },
  'gpt-5.4-mini': { input: 1, cacheRead: 0.0933, cacheWrite: 0, cacheWrite1h: 0, output: 6 },
  'gpt-5.5': { input: 1, cacheRead: 0.1, cacheWrite: 0, cacheWrite1h: 0, output: 6 },
  'gpt-5.6-sol': { input: 1, cacheRead: 0.1, cacheWrite: 1.25, cacheWrite1h: 2, output: 6 },
  'gemini-2.5-pro': { input: 1, cacheRead: 0.096, cacheWrite: 0, cacheWrite1h: 0, output: 8 },
  'gemini-3-flash-preview': { input: 1, cacheRead: 0.1, cacheWrite: 0, cacheWrite1h: 0, output: 6 },
  'gemini-3.1-pro-preview': { input: 1, cacheRead: 0.1, cacheWrite: 0, cacheWrite1h: 0, output: 6 },
  'gemini-3.5-flash': { input: 1, cacheRead: 0.1, cacheWrite: 0, cacheWrite1h: 0, output: 6 },
  'gemini-4-argon': { input: 1, cacheRead: 0.05, cacheWrite: 0, cacheWrite1h: 0, output: 5 },
  'gemini-4-carbon': { input: 1, cacheRead: 0.05, cacheWrite: 0, cacheWrite1h: 0, output: 5 },
};

/** Anthropic cache-hit ratios that differ from the 0.1x family default. */
const CLAUDE_CACHE_READ: ReadonlyArray<{ pattern: RegExp; cacheRead: number }> = [
  { pattern: /claude-(opus|sonnet)-5-5\b/, cacheRead: 0.05 },
  { pattern: /claude-(fable|mythos)-5-[12]\b/, cacheRead: 0.025 },
];

/** Per-token USD rates as a provider reports them (pi-ai `ModelCost`). */
export interface LiveCostRates {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

/** A char-count estimate of a text's tokens (~4 characters each). */
export function approxTokens(text: string): number {
  return Math.max(1, Math.floor(text.length / 4));
}

/** Normalizes a billed model id: a router prefix and a variant suffix are dropped. */
export function normalizeModelId(modelId: string): string {
  const raw = (modelId ?? '').trim().toLowerCase();
  if (!raw) return '';
  const tail = raw.includes('/') ? raw.slice(raw.lastIndexOf('/') + 1) : raw;
  return tail.split(':')[0];
}

/** The Anthropic family curve, with the model's own cache-hit ratio where it differs. */
function claudeWeights(key: string): PricingWeights {
  for (const entry of CLAUDE_CACHE_READ) {
    if (entry.pattern.test(key)) return { ...NEUTRAL_WEIGHTS, cacheRead: entry.cacheRead };
  }
  return { ...NEUTRAL_WEIGHTS };
}

/** Family default used when a model id is not in the snapshot. */
function familyWeights(key: string): PricingWeights | undefined {
  if (key.includes('claude')) return claudeWeights(key);
  if (key.startsWith('gpt') || key.startsWith('o1') || key.startsWith('o3')) return { ...NEUTRAL_WEIGHTS };
  if (key.startsWith('gemini')) return { input: 1, cacheRead: 0.1, cacheWrite: 0, cacheWrite1h: 0, output: 6 };
  return undefined;
}

/** Ratios derived from a live per-token price table (input price is the base). */
export function weightsFromLiveCost(cost: LiveCostRates): PricingWeights | undefined {
  if (!cost || !(cost.input > 0)) return undefined;
  return {
    input: 1,
    cacheRead: cost.cacheRead / cost.input,
    cacheWrite: cost.cacheWrite / cost.input,
    cacheWrite1h: cost.cacheWrite / cost.input,
    output: cost.output / cost.input,
  };
}

/**
 * Resolves the weight table for a billed model id.
 * Faithful to TokenEconomizer: an id with no entry is NOT silently mispriced — the
 * caller sees which source was used and can decide.
 */
export function resolvePricing(modelId: string, liveCost?: LiveCostRates): ResolvedPricing {
  const key = normalizeModelId(modelId);
  const live = liveCost ? weightsFromLiveCost(liveCost) : undefined;
  if (live) return { weights: live, source: 'live-model-cost', model: key };
  const table = MODEL_WEIGHTS[key];
  if (table) return { weights: { ...table }, source: 'model-table', model: key };
  const family = familyWeights(key);
  if (family) return { weights: family, source: 'family-default', model: key };
  return { weights: { ...NEUTRAL_WEIGHTS }, source: 'neutral-fallback', model: key };
}

/** Cache-aware effective cost of one call, in fresh-input-token equivalents. */
export function effectiveTokens(usage: TokenUsage, weights: PricingWeights): number {
  const cacheWrite = Math.max(0, usage.cacheWrite || 0);
  const cacheWrite1h = Math.min(cacheWrite, Math.max(0, usage.cacheWrite1h ?? 0));
  const freshWrite = cacheWrite - cacheWrite1h;
  return (
    (usage.input || 0) * weights.input +
    (usage.cacheRead || 0) * weights.cacheRead +
    freshWrite * weights.cacheWrite +
    cacheWrite1h * weights.cacheWrite1h +
    (usage.output || 0) * weights.output
  );
}
