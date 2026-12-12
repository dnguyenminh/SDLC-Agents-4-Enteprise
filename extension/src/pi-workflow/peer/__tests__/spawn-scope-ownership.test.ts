/**
 * SA4E-445 fix #7 — the SPAWN path refuses a duplicate scope + a review
 * worker is a leaf.
 *
 * UAT 2026-11-27: the same scope was reviewed three times in parallel because
 * nothing stopped a second spawn. The spawn path now claims the scope BEFORE
 * creating a tab: the second claim is refused with DUPLICATE_SCOPE.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { makeHarness, metaFor, TAB_A, TAB_B } from '../../../__tests__/peer/helpers.js';
import { buildPeerSpawnParallelTool, buildPeerSpawnTabTool } from '../tab-tools.js';
import { getAgentRuns, resetAgentRuns } from '../agent-runs.js';

const parse = (res: unknown): any => JSON.parse((res as { content: Array<{ text: string }> }).content[0].text);

/** Sleep helper (the first worker stays alive while the second is refused). */
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

beforeEach(() => resetAgentRuns());
afterEach(() => resetAgentRuns());

describe('fix #7 — the spawn path refuses a duplicate scope', () => {
  it('skips the second worker when the scope already has a live owner', async () => {
    const h = makeHarness({
      promptTurn: vi.fn(async () => {
        await sleep(150);
        return { text: 'review done', toolCalls: [{ name: 'read_code_block' }], stopReason: 'stop' };
      }),
    });
    h.registry.register(TAB_A, metaFor(TAB_A));
    const tool = buildPeerSpawnParallelTool(TAB_A, h.bus);

    const first = tool.execute('c1', {
      workers: [{ role: 'qa-agent', task: 'review e2e/src', title: 'qa-agent → e2e/src', scope: 'e2e/src', timeoutMs: 30 }],
    });
    await sleep(40);
    const second = await tool.execute('c2', {
      workers: [{ role: 'qa-agent', task: 'review e2e/src again', title: 'qa-agent → e2e/src (retry)', scope: 'e2e/src', timeoutMs: 30 }],
    });

    const secondWorker = parse(second).results[0];
    expect(secondWorker.status).toBe('skipped');
    expect(secondWorker.error).toContain('DUPLICATE_SCOPE');
    await first;
  });

  it('allows a different scope to run in parallel', async () => {
    const h = makeHarness({
      promptTurn: vi.fn(async () => {
        await sleep(120);
        return { text: 'review done', toolCalls: [{ name: 'read_code_block' }], stopReason: 'stop' };
      }),
    });
    h.registry.register(TAB_A, metaFor(TAB_A));
    const tool = buildPeerSpawnParallelTool(TAB_A, h.bus);

    const res = await tool.execute('c1', {
      workers: [
        { role: 'qa-agent', task: 'review e2e/src', title: 'qa → e2e/src', scope: 'e2e/src', timeoutMs: 30 },
        { role: 'security-agent', task: 'review backend/src', title: 'sec → backend/src', scope: 'backend/src', timeoutMs: 30 },
      ],
    });
    const workers = parse(res).results;
    expect(workers).toHaveLength(2);
    expect(workers.filter((w: any) => w.status === 'skipped')).toHaveLength(0);
  });
});

describe('fix #7 — the ASYNC spawn path has the same ownership', () => {
  it('opens a queryable run for an async worker', async () => {
    const h = makeHarness({
      promptTurn: vi.fn(async () => {
        await sleep(150);
        return { text: 'review done', toolCalls: [{ name: 'read_code_block' }], stopReason: 'stop' };
      }),
    });
    h.registry.register(TAB_A, metaFor(TAB_A));
    const tool = buildPeerSpawnParallelTool(TAB_A, h.bus);

    await tool.execute('c1', {
      async: true,
      workers: [{ role: 'qa-agent', task: 'review e2e/src', title: 'qa → e2e/src', scope: 'e2e/src' }],
    });
    const runs = getAgentRuns().list({ parentTabId: TAB_A });
    expect(runs).toHaveLength(1);
    expect(runs[0]!.scope).toBe('e2e/src');
    expect(runs[0]!.state).toBe('running');
  });

  it('refuses a second async worker on a live scope (DUPLICATE_SCOPE)', async () => {
    const h = makeHarness({
      promptTurn: vi.fn(async () => {
        await sleep(150);
        return { text: 'review done', toolCalls: [{ name: 'read_code_block' }], stopReason: 'stop' };
      }),
    });
    h.registry.register(TAB_A, metaFor(TAB_A));
    const tool = buildPeerSpawnParallelTool(TAB_A, h.bus);

    await tool.execute('c1', {
      async: true,
      workers: [{ role: 'qa-agent', task: 'review e2e/src', title: 'qa → e2e/src', scope: 'e2e/src' }],
    });
    const second = await tool.execute('c2', {
      async: true,
      workers: [{ role: 'qa-agent', task: 'review e2e/src again', title: 'qa → e2e/src (retry)', scope: 'e2e/src' }],
    });
    const body = parse(second);
    expect(body.workers).toHaveLength(0);
    expect(body.skipped).toHaveLength(1);
    expect(body.skipped[0].reason).toContain('DUPLICATE_SCOPE');
  });
});

describe('fix #7 — the SINGLE spawn path owns its scope too', () => {
  it('refuses a second peer_spawn_tab on a live scope (PEER_015)', async () => {
    const h = makeHarness({
      promptTurn: vi.fn(async () => {
        await sleep(150);
        return { text: 'review done', toolCalls: [{ name: 'read_code_block' }], stopReason: 'stop' };
      }),
    });
    h.registry.register(TAB_A, metaFor(TAB_A));
    const tool = buildPeerSpawnTabTool(TAB_A, h.bus);

    const first = tool.execute('c1', { role: 'qa-agent', title: 'qa → e2e/src', scope: 'e2e/src', task: 'review e2e/src' });
    await sleep(40);
    const second = await tool.execute('c2', { role: 'qa-agent', title: 'qa → e2e/src (again)', scope: 'e2e/src', task: 'review e2e/src again' });

    const body = parse(second);
    expect(body.error.code).toBe('PEER_015');
    expect(body.error.message).toContain('DUPLICATE_SCOPE');
    await first;
  });

  it('allows a different scope on the single spawn path', async () => {
    const h = makeHarness({
      promptTurn: vi.fn(async () => {
        await sleep(120);
        return { text: 'review done', toolCalls: [{ name: 'read_code_block' }], stopReason: 'stop' };
      }),
    });
    h.registry.register(TAB_A, metaFor(TAB_A));
    const tool = buildPeerSpawnTabTool(TAB_A, h.bus);

    const res = await tool.execute('c1', { role: 'qa-agent', title: 'qa → backend/src', scope: 'backend/src', task: 'review backend/src' });
    expect(parse(res).error).toBeUndefined();
  });
});

describe('fix #7 — a review worker is a leaf (no nested workers)', () => {
  it('refuses peer_spawn_parallel from a read-only review worker', async () => {
    const h = makeHarness();
    h.registry.register(TAB_B, metaFor(TAB_B, { readOnly: true, spawnedByPeer: true, depth: 1 }));
    const res = await buildPeerSpawnParallelTool(TAB_B, h.bus).execute('c1', {
      workers: [{ role: 'dev-agent', task: 'write the report' }],
    });
    const body = parse(res);
    expect(body.error.code).toBe('PEER_011');
    expect(body.error.message).toContain('REVIEW_WORKER_LEAF');
  });

  it('still allows a NON-review worker to spawn (worker-as-coordinator)', async () => {
    const h = makeHarness({
      promptTurn: vi.fn(async () => ({ text: 'ok', toolCalls: [], stopReason: 'stop' })),
    });
    h.registry.register(TAB_B, metaFor(TAB_B, { spawnedByPeer: true, depth: 1 }));
    const res = await buildPeerSpawnParallelTool(TAB_B, h.bus).execute('c1', {
      workers: [{ role: 'dev-agent', task: 'do it', timeoutMs: 200 }],
    });
    expect(parse(res).error).toBeUndefined();
  });
});
