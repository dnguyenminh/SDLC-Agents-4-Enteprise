/**
 * SA4E-445 — the LIMITS of `peer_spawn_parallel`: input validation (PEER_010),
 * the bounded concurrency (2 workers on a local LLM, 5 on a cloud LLM) and
 * the global delegation budget (P2: 24 workers/session, 4 concurrent,
 * 400K worker tokens/session).
 *
 * Sibling of `peer-parallel.test.ts` (same feature, split to respect the
 * 200-line file budget).
 */
import { describe, it, expect, afterEach } from 'vitest';
import { makeHarness, metaFor, TAB_A } from '../../../__tests__/peer/helpers.js';
import { buildPeerSpawnParallelTool, resolveConcurrencyLimit } from '../tab-tools.js';
import {
  resetSessionHostGatewayContext,
  setSessionHostGatewayContext,
} from '../session-gateway.js';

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
  afterEach(() => resetSessionHostGatewayContext());

  it('runs 2 workers concurrently on a local LLM and 5 on a cloud LLM', () => {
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
    expect(resolveConcurrencyLimit(cloud.bus, TAB_A)).toBe(5);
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