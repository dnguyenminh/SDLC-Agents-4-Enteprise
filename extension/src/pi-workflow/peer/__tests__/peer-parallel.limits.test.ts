/**
 * SA4E-445 — the LIMITS of `peer_spawn_parallel`: input validation (PEER_010),
 * the bounded concurrency (2 workers on a local LLM, `harness.cloudMaxConcurrency`
 * on a cloud LLM — default 3) and the 429 pacing (SA4E-454 1D-4b).
 *
 * Sibling of `peer-parallel.test.ts` (same feature, split to respect the
 * 200-line file budget).
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { makeHarness, metaFor, TAB_A } from '../../../__tests__/peer/helpers.js';
import { buildPeerSpawnParallelTool, resolveConcurrencyLimit } from '../tab-tools.js';
import {
  getStaggerDelay, record429Hit, resetPacingState,
  STAGGER_MAX_MS, STAGGER_MIN_MS,
} from '../spawn-concurrency.js';
import {
  resetSessionHostGatewayContext,
  setSessionHostGatewayContext,
} from '../session-gateway.js';

/** SA4E-454 1D-4b: the cloudMaxConcurrency setting is overridable in tests. */
const cloudMaxSpy = vi.hoisted(() => ({ value: 3 }));
vi.mock('../../../config/harness-settings.js', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../../../config/harness-settings.js')>();
  return { ...mod, getCloudMaxConcurrency: () => cloudMaxSpy.value };
});

const parse = (res: unknown): any =>
  JSON.parse((res as { content: Array<{ text: string }> }).content[0].text);

describe('peer_spawn_parallel — input validation', () => {

  it('rejects an empty workers array with PEER_010', async () => {
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A));
    const tool = buildPeerSpawnParallelTool(TAB_A, h.bus);

    const body = parse(await tool.execute('call-empty', { workers: [] }));
    expect(body.error?.code).toBe('PEER_010');
    expect(body.error?.message).toContain('non-empty workers array');
    expect(h.ensureCalls).toHaveLength(0);
  });

  it('rejects a worker with a blank role or task with PEER_010', async () => {
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A));
    const tool = buildPeerSpawnParallelTool(TAB_A, h.bus);

    const body = parse(await tool.execute('call-blank', {
      workers: [{ role: 'dev-agent', task: '   ' }],
    }));
    expect(body.error?.code).toBe('PEER_010');
    expect(body.error?.message).toContain('non-empty role and task');
    expect(h.ensureCalls).toHaveLength(0);
  });
});

describe('peer_spawn_parallel — bounded concurrency, no delegation budget', () => {
  afterEach(() => {
    resetSessionHostGatewayContext();
    resetPacingState(TAB_A);
    cloudMaxSpy.value = 3;
  });

  it('runs 2 workers concurrently on a local LLM and cloudMaxConcurrency (default 3) on a cloud LLM', () => {
    const local = makeHarness();
    local.registry.register(TAB_A, metaFor(TAB_A, { providerId: 'lmstudio', configuredModelId: 'qwen-text' }));
    expect(resolveConcurrencyLimit(local.bus, TAB_A)).toBe(2);

    setSessionHostGatewayContext({
      providerId: 'openai',
      configuredModelId: 'gpt-4o-mini',
      baseUrl: 'https://api.openai.com/v1',
    });
    const cloud = makeHarness();
    cloud.registry.register(TAB_A, metaFor(TAB_A, { providerId: 'openai', configuredModelId: 'gpt-4o-mini' }));
    expect(resolveConcurrencyLimit(cloud.bus, TAB_A)).toBe(3); // SA4E-454 1D-4b: default 3, was 5
  });

  it('SA4E-454 1D-4b: the harness.cloudMaxConcurrency setting overrides the cloud limit', () => {
    setSessionHostGatewayContext({ providerId: 'openai', configuredModelId: 'gpt-4o-mini' });
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A, { providerId: 'openai', configuredModelId: 'gpt-4o-mini' }));
    cloudMaxSpy.value = 5;
    expect(resolveConcurrencyLimit(h.bus, TAB_A)).toBe(5);
    cloudMaxSpy.value = 1;
    expect(resolveConcurrencyLimit(h.bus, TAB_A)).toBe(1);
  });

  it('SA4E-454 1D-4b: a worker 429 paces the caller — concurrency 1 + stagger 2s–5s, reset on clean run', () => {
    setSessionHostGatewayContext({ providerId: 'openai', configuredModelId: 'gpt-4o-mini' });
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A, { providerId: 'openai', configuredModelId: 'gpt-4o-mini' }));
    expect(resolveConcurrencyLimit(h.bus, TAB_A)).toBe(3);
    expect(getStaggerDelay(TAB_A)).toBe(0);

    record429Hit(TAB_A); // worker died with HTTP 429
    expect(resolveConcurrencyLimit(h.bus, TAB_A)).toBe(1); // next spawns run solo
    expect(getStaggerDelay(TAB_A)).toBe(STAGGER_MIN_MS); // 2s

    record429Hit(TAB_A);
    record429Hit(TAB_A);
    const delay = getStaggerDelay(TAB_A);
    expect(delay).toBeGreaterThanOrEqual(STAGGER_MIN_MS);
    expect(delay).toBeLessThanOrEqual(STAGGER_MAX_MS); // capped at 5s

    resetPacingState(TAB_A); // a clean run resets the pacing
    expect(resolveConcurrencyLimit(h.bus, TAB_A)).toBe(3);
    expect(getStaggerDelay(TAB_A)).toBe(0);
  });

  it('runs every requested worker — no global cap (old cap was 24/session)', async () => {
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A));
    const tool = buildPeerSpawnParallelTool(TAB_A, h.bus);
    const workers = Array.from({ length: 26 }, (_, i) => ({ role: 'dev-agent', task: `Review module ${i}`, headless: true }));
    const body = parse(await tool.execute('call-many', { workers }));
    expect(body.error).toBeUndefined();
    expect(body.results).toHaveLength(26);
    expect(body.budgetNote).toBeUndefined();
  });
});