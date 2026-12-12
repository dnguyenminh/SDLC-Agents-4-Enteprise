/**
 * SA4E-445 D2 — the spawn guard: a worker MUST inherit a KNOWN workspace root.
 *
 * UAT (2026-11-26): after the caller tab was deregistered (its turn timed
 * out), `peer_spawn_tab` still created a child with `workspaceRoot=''` — and
 * `resolveContainedPath('', rel)` resolved against `process.cwd()` (the Kiro
 * install dir), so the child READ and WROTE files outside the workspace.
 */
import { describe, it, expect } from 'vitest';
import * as path from 'node:path';
import { makeHarness, metaFor, TAB_A, TAB_B } from '../../../__tests__/peer/helpers.js';
import { buildPeerSpawnTabTool, buildPeerSpawnParallelTool } from '../tab-tools.js';
import { resolveSpawnWorkspaceRoot } from '../spawn-guard.js';
import { resolveContainedPath } from '../../../pi-agent/context-retrieval/path-containment.js';

const parse = (res: unknown): any =>
  JSON.parse((res as { content: Array<{ text: string }> }).content[0].text);

describe('D2 — spawn guard (fail fast on an unknown caller/root)', () => {
  it('refuses the spawn when the caller is not registered', async () => {
    const h = makeHarness();
    // TAB_A was never registered.
    const res = await buildPeerSpawnTabTool(TAB_A, h.bus).execute('call-1', { role: 'dev-agent', task: 'do it' });
    const body = parse(res);
    expect(body.error?.code).toBe('PEER_014');
    expect(body.error?.message).toContain('not registered');
    // Zero state: no child tab was created.
    expect(h.registry.size).toBe(0);
  });

  it('refuses the spawn when the caller workspace root is empty', async () => {
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A, { workspaceRoot: '' }));
    const res = await buildPeerSpawnTabTool(TAB_A, h.bus).execute('call-2', { role: 'dev-agent', task: 'do it' });
    const body = parse(res);
    expect(body.error?.code).toBe('PEER_014');
    expect(body.error?.message).toContain('workspace root is unknown');
    // Zero state: only the caller is registered — no child was created.
    expect(h.registry.size).toBe(1);
    expect(h.registry.snapshot(TAB_A).filter((p) => !p.self)).toHaveLength(0);
  });

  it('refuses peer_spawn_parallel for the same reason', async () => {
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A, { workspaceRoot: '' }));
    const res = await buildPeerSpawnParallelTool(TAB_A, h.bus).execute('call-3', {
      workers: [{ role: 'dev-agent', task: 'do it' }],
    });
    const body = parse(res);
    expect(body.error?.code).toBe('PEER_014');
    expect(h.registry.size).toBe(1);
  });

  it('the guard exposes the real root for a healthy caller', () => {
    const h = makeHarness();
    h.registry.register(TAB_B, metaFor(TAB_B));
    const guard = resolveSpawnWorkspaceRoot(h.bus, TAB_B);
    expect(guard.ok).toBe(true);
    if (guard.ok) expect(guard.workspaceRoot).toBe(metaFor(TAB_B).workspaceRoot);
  });
});

describe('D2 — path containment is fail-closed on an unknown root', () => {
  it('never falls back to process.cwd() when the root is empty', () => {
    expect(resolveContainedPath('', 'documents/SECURITY-REPORT.md')).toBeNull();
    expect(resolveContainedPath('   ', 'documents/SECURITY-REPORT.md')).toBeNull();
  });

  it('still resolves paths under a known root', () => {
    const root = path.resolve(__dirname, '../../../../..');
    const abs = resolveContainedPath(root, 'extension/src/pi-workflow/peer/bus.ts');
    expect(abs).not.toBeNull();
    expect(abs!.startsWith(root)).toBe(true);
  });
});
