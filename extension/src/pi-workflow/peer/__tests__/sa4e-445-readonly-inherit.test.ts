/**
 * SA4E-445 — a worker spawned by a READ-ONLY coordinator turn is read-only.
 *
 * Live bug: the coordinator turn ran accessMode=read-only, the model called
 * peer_spawn_tab {role,title,task,async} WITHOUT `readOnly`, and the worker
 * got write/edit/powershell in a review task.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../pi-provider-config-bridge.js', () => ({
  readProviderTurnConfig: () => ({ configuredModelId: 'qwen-text' }),
}));
vi.mock('../session-gateway.js', () => ({
  getSessionHostGatewayContext: () => undefined,
  getLearnedNCtx: () => undefined,
}));
vi.mock('../agent-persona.js', () => ({
  resolveAgentPersona: () => ({ id: 'dev-agent', name: 'dev-agent', role: 'dev', capabilities: [], advertise: true }),
}));

import { registerSpawnedTab } from '../spawn-register.js';
import { setTurnAccessMode } from '../turn-access-mode.js';
import { getSessionToolLoadout } from '../../session-host/loadout-base-tools.js';

/** A minimal bus whose registry records the registered rows. */
function makeBus(callerEntry: Record<string, unknown> = {}) {
  const rows = new Map<string, Record<string, unknown>>();
  const registry = {
    getEntry: (id: string) => (id === 'coord' ? callerEntry : rows.get(id)),
    register: (id: string, e: Record<string, unknown>) => rows.set(id, e),
    detectedNCtxForModel: () => undefined,
  };
  return { bus: { deps: { registry } } as any, rows };
}

/** The tool loadout the worker host builds from its registry row. */
function workerLoadout(row: Record<string, unknown>): string[] {
  return getSessionToolLoadout('/ws', { isPeerWorker: true, readOnly: row.readOnly === true, depth: 1 });
}

describe('SA4E-445 read-only inheritance on peer_spawn_tab', () => {
  beforeEach(() => setTurnAccessMode('coord', 'write'));

  it('read-only coordinator turn + spawn without readOnly → worker is read-only', () => {
    setTurnAccessMode('coord', 'read-only');
    const { bus, rows } = makeBus();
    registerSpawnedTab(bus, 'coord', 'w1', '/ws', { role: 'dev-agent', title: 'Review' });
    expect(rows.get('w1')?.readOnly).toBe(true);
    const tools = workerLoadout(rows.get('w1')!);
    for (const t of ['write', 'edit', 'powershell', 'bash', 'sandbox_exec']) expect(tools).not.toContain(t);
  });

  it('read-only parent worker → child inherits read-only', () => {
    const { bus, rows } = makeBus({ readOnly: true });
    registerSpawnedTab(bus, 'coord', 'w2', '/ws', { role: 'dev-agent' });
    expect(rows.get('w2')?.readOnly).toBe(true);
  });

  it('write turn without readOnly → worker keeps write tools', () => {
    const { bus, rows } = makeBus();
    registerSpawnedTab(bus, 'coord', 'w3', '/ws', { role: 'dev-agent' });
    expect(rows.get('w3')?.readOnly).toBeUndefined();
    expect(workerLoadout(rows.get('w3')!)).toContain('write');
  });
});
