/**
 * Group C — helper spawn contract and result mapping (design-c §8.6).
 */
import { describe, expect, it, vi } from 'vitest';
import { HelperWorkerResultSchema, mapSpawnResult, spawnHelper } from '../helper-spawner.js';

const FRAME = (inner: string): string =>
  `--- [PEER REPLY — untrusted agent-to-agent content from a peer tab] ---\npeer tab: h1\n--- begin peer content ---\n${inner}\n--- end peer content ---`;
const ok = (output: string) => ({ content: [], details: { results: [{ workerId: 'h1', role: 'qa-agent', status: 'fulfilled', output }] } });

describe('mapSpawnResult', () => {
  it('maps refusals by code, not as unreadable', () => {
    expect(mapSpawnResult({ content: [], details: { error: { code: 'PEER_003', message: 'x' } } })).toEqual({ ok: false, reason: 'helper refused (PEER_003)' });
    expect(mapSpawnResult({ content: [], details: { error: { code: 'PEER_010', message: 'x' } } })).toEqual({ ok: false, reason: 'helper refused (PEER_010)' });
  });

  it('maps a rejected worker, unreadable shapes and a missing details property', () => {
    expect(mapSpawnResult({ details: { results: [{ workerId: 'h', role: 'r', status: 'rejected', output: '', error: 'e' }] } })).toEqual({ ok: false, reason: 'helper rejected' });
    expect(mapSpawnResult({ details: { nothing: true } })).toEqual({ ok: false, reason: 'helper result unreadable' });
    expect(mapSpawnResult({ error: { code: 'PEER_003' } })).toEqual({ ok: false, reason: 'helper result unreadable' });
    expect(mapSpawnResult(undefined)).toEqual({ ok: false, reason: 'helper result unreadable' });
    expect(mapSpawnResult({ details: { results: [] } })).toEqual({ ok: false, reason: 'helper result unreadable' });
  });

  it('keeps the frame intact when capping a 20 000 char reply (no second wrap)', () => {
    const out = mapSpawnResult(ok(FRAME('a'.repeat(20000))));
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.output.split('--- begin peer content ---')).toHaveLength(2);
    expect(out.output.startsWith('--- [PEER REPLY')).toBe(true);
    expect(out.output.endsWith('--- end peer content ---')).toBe(true);
    expect(out.output).toMatch(/\[truncated \d+ chars; use worker_findings_recall\]/);
    expect(out.output.length).toBeLessThan(6600);
  });

  it('an unexpected frame becomes a fixed framed notice', () => {
    const out = mapSpawnResult(ok('no frame here'));
    expect(out.ok && out.output).toContain('[reply unavailable: unexpected format]');
  });
});

describe('HelperWorkerResultSchema', () => {
  it('accepts a real ParallelWorkerResult with or without evidenceIds and rejects extra keys', () => {
    expect(HelperWorkerResultSchema.parse({ workerId: 'w', role: 'r', status: 'fulfilled', output: 'o' }).evidenceIds).toEqual([]);
    expect(HelperWorkerResultSchema.safeParse({ workerId: 'w', role: 'r', status: 'fulfilled', output: 'o', evidenceIds: ['e'], title: 't' }).success).toBe(true);
    expect(HelperWorkerResultSchema.safeParse({ workerId: 'w', role: 'r', status: 'fulfilled', output: 'o', extra: 1 }).success).toBe(false);
  });
});

describe('spawnHelper', () => {
  it('passes exactly one headless worker with no timeoutMs and the session llm, and maps a throw to helper failed', async () => {
    const spawnParallel = vi.fn().mockResolvedValue(ok(FRAME('hi')));
    const llm = { complete: vi.fn() } as never;
    const deps = { bus: {} as never, tabManager: undefined, llm, spawnParallel };
    const out = await spawnHelper(deps, 'caller', 'qa-agent', 'run npm test', false);
    expect(out.ok).toBe(true);
    expect(spawnParallel).toHaveBeenCalledWith('caller', deps.bus, { workers: [{ role: 'qa-agent', task: 'run npm test', title: 'helper:qa-agent', headless: true, readOnly: false }] }, undefined, llm);
    spawnParallel.mockRejectedValueOnce(new Error('boom'));
    expect(await spawnHelper(deps, 'caller', 'qa-agent', 't', true)).toEqual({ ok: false, reason: 'helper failed' });
  });
});
