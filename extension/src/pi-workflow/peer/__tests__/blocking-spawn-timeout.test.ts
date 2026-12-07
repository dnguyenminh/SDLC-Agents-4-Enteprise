/**
 * SA4E-445 D4 — a BLOCKING spawn is bounded.
 *
 * UAT (2026-11-26): one `peer_spawn_tab` blocked for 20.25 minutes — the
 * parent froze inside the tool call, its watchdog fired, and the whole worker
 * tree was killed while the child was still running.
 *
 * The fix: the blocking wait has a budget (10 min by default,
 * `SDLC_BLOCKING_SPAWN_TIMEOUT_MS`). On expiry the caller gets PEER_006 WITH
 * the task id and `status: 'running'` — the child KEEPS running and can be
 * waited on with `peer_wait` (never spawn a duplicate worker).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { makeHarness, metaFor, flushTurn, TAB_A } from '../../../__tests__/peer/helpers.js';
import { buildPeerSpawnTabTool, buildPeerSpawnParallelTool } from '../tab-tools.js';

const parse = (res: unknown): any => JSON.parse((res as { content: Array<{ text: string }> }).content[0].text);

afterEach(() => {
  delete process.env.SDLC_BLOCKING_SPAWN_TIMEOUT_MS;
});

describe('D4 — the blocking spawn is bounded', () => {
  it('returns status running + the task id when the wait expires (the child keeps working)', async () => {
    process.env.SDLC_BLOCKING_SPAWN_TIMEOUT_MS = '60';
    let release: (v: { text: string }) => void = () => { /* replaced below */ };
    const h = makeHarness({
      promptTurn: vi.fn(() => new Promise<{ text: string }>((resolve) => { release = resolve; })),
    });
    h.registry.register(TAB_A, metaFor(TAB_A));

    const res = await buildPeerSpawnTabTool(TAB_A, h.bus).execute('call-d4', {
      role: 'dev-agent',
      task: 'a very long job',
      async: false,
    });
    const body = parse(res);

    expect(body.status).toBe('running');
    expect(body.taskId).toMatch(/^t-/);
    expect(body.note).toContain('peer_wait');
    // The child was NOT closed — it is still registered and still running.
    expect(h.registry.getEntry(body.tabId)).toBeDefined();

    // Clean-up: let the child finish so no pending turn survives the test.
    release({ text: 'done' });
    await flushTurn(6);
  });

  it('reports the still-running child in the parallel summary', async () => {
    process.env.SDLC_BLOCKING_SPAWN_TIMEOUT_MS = '60';
    let release: (v: { text: string }) => void = () => { /* replaced below */ };
    const h = makeHarness({
      promptTurn: vi.fn(() => new Promise<{ text: string }>((resolve) => { release = resolve; })),
    });
    h.registry.register(TAB_A, metaFor(TAB_A));

    const res = await buildPeerSpawnParallelTool(TAB_A, h.bus).execute('call-d4-p', {
      workers: [{ role: 'dev-agent', task: 'a very long job' }],
    });
    const body = parse(res);

    expect(body.results[0].status).toBe('running');
    expect(body.results[0].taskId).toMatch(/^t-/);
    expect(body.summary).toContain('still running');
    // The child KEEPS running — it must not be closed on a wait expiry.
    expect(h.registry.getEntry(body.results[0].workerId)).toBeDefined();

    release({ text: 'done' });
    await flushTurn(6);
  });
});
