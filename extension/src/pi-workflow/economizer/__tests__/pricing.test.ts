/** SA4E-445 B0: cache-aware effective-cost weighting. */
import { describe, it, expect } from 'vitest';
import {
  MODEL_WEIGHTS, NEUTRAL_WEIGHTS, approxTokens, effectiveTokens,
  normalizeModelId, resolvePricing, weightsFromLiveCost,
} from '../pricing.js';

describe('resolvePricing', () => {
  it('prefers the LIVE model cost table over the static snapshot', () => {
    const r = resolvePricing('gpt-4o', { input: 1, output: 4, cacheRead: 0.5, cacheWrite: 1 });
    expect(r.source).toBe('live-model-cost');
    expect(r.weights.cacheRead).toBe(0.5);
    expect(r.weights.output).toBe(4);
  });

  it('falls back to the static snapshot for a known model', () => {
    const r = resolvePricing('claude-sonnet-5');
    expect(r.source).toBe('model-table');
    expect(r.weights.output).toBe(NEUTRAL_WEIGHTS.output);
  });

  it('uses the family default for an unknown model of a known family', () => {
    const r = resolvePricing('gemini-9-ultra');
    expect(r.source).toBe('family-default');
    expect(r.weights.output).toBeGreaterThan(1);
  });

  it('degrades to the neutral curve instead of throwing (an extension must not break a turn)', () => {
    const r = resolvePricing('some-unknown-model');
    expect(r.source).toBe('neutral-fallback');
    expect(r.weights).toEqual(NEUTRAL_WEIGHTS);
  });

  it('normalizes a router id and a variant suffix', () => {
    expect(normalizeModelId('anthropic/claude-sonnet-5')).toBe('claude-sonnet-5');
    expect(normalizeModelId('openai/gpt-4o:free')).toBe('gpt-4o');
  });

  it('has no live weights when the input price is zero (gateway models report zeros)', () => {
    expect(weightsFromLiveCost({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 })).toBeUndefined();
  });
});

describe('effectiveTokens', () => {
  const weights = { input: 1, cacheRead: 0.1, cacheWrite: 1.25, cacheWrite1h: 2, output: 5 };

  it('charges a cache read at its discounted rate', () => {
    const tokens = effectiveTokens(
      { input: 100, output: 0, cacheRead: 1000, cacheWrite: 0, totalTokens: 1100 },
      weights,
    );
    expect(tokens).toBe(100 + 100);
  });

  it('prices the 1h part of a cache write at its own rate', () => {
    const tokens = effectiveTokens(
      { input: 0, output: 0, cacheRead: 0, cacheWrite: 100, cacheWrite1h: 40, totalTokens: 100 },
      weights,
    );
    expect(tokens).toBe(60 * 1.25 + 40 * 2);
  });

  it('prices output at the output rate', () => {
    const tokens = effectiveTokens(
      { input: 0, output: 10, cacheRead: 0, cacheWrite: 0, totalTokens: 10 },
      weights,
    );
    expect(tokens).toBe(50);
  });
});

describe('helpers', () => {
  it('estimates tokens at ~4 characters each', () => {
    expect(approxTokens('abcd')).toBe(1);
    expect(approxTokens('a'.repeat(40))).toBe(10);
  });

  it('exposes a static snapshot for the provider families the extension drives', () => {
    expect(MODEL_WEIGHTS['gpt-5.6-sol']).toBeDefined();
    expect(MODEL_WEIGHTS['claude-opus-5']).toBeDefined();
  });
});
