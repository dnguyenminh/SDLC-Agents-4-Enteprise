/**
 * Unit tests for ToolPolicyStore (SA4E-483).
 * Covers DDL bootstrap, defaults, upsert, cache TTL + write-through invalidation,
 * collision-free cache keys (SEC-483-09), and persistence across fresh store instances.
 */
import { describe, it, expect, vi } from 'vitest';
import { ToolPolicyStore, getSharedToolPolicyStore, setSharedToolPolicyStore } from '../ToolPolicyStore.js';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';

function createFakeAdapter() {
  const rows = new Map<string, Record<string, unknown>>();
  const ddlCalls: string[] = [];
  let getCalls = 0;

  const adapter = {
    runAsync: vi.fn(async (sql: string, params: unknown[]) => {
      if (sql.includes('CREATE TABLE IF NOT EXISTS mcp_tool_policies')) {
        ddlCalls.push(sql);
        return { changes: 0 };
      }
      if (sql.includes('INSERT INTO mcp_tool_policies')) {
        const [server_id, tool_name, visibility, output_masking, require_approval, updated_by] = params;
        rows.set(JSON.stringify([server_id, tool_name]), {
          server_id, tool_name, visibility, output_masking, require_approval, updated_by,
          updated_at: new Date().toISOString(),
        });
        return { changes: 1 };
      }
      if (sql.includes('DELETE FROM mcp_tool_policies')) {
        rows.delete(JSON.stringify([params[0], params[1]]));
        return { changes: 1 };
      }
      return { changes: 0 };
    }),
    getAsync: vi.fn(async (_sql: string, params: unknown[]) => {
      getCalls++;
      return rows.get(JSON.stringify([params[0], params[1]])) ?? null;
    }),
    allAsync: vi.fn(async (_sql: string, params: unknown[]) => {
      return [...rows.values()].filter((r) => r.server_id === params[0]);
    }),
  } as unknown as DatabaseAdapter;

  return { adapter, rows, ddlCalls, getGetCalls: () => getCalls };
}

describe('ToolPolicyStore', () => {
  it('applies default pii-secrets masking to DEFAULT_READ_DATA_TOOLS and none to others', async () => {
    const store = new ToolPolicyStore(null);
    const memSearch = await store.getEffectivePolicy('code-intel', 'mem_search');
    expect(memSearch.outputMasking).toBe('pii-secrets');
    expect(memSearch.visibility).toBe('visible');
    expect(memSearch.requireApproval).toBe('default');
    expect(memSearch.isDefault).toBe(true);

    const other = await store.getEffectivePolicy('code-intel', 'orchestration_status');
    expect(other.outputMasking).toBe('none');
    expect(other.isDefault).toBe(true);
  });

  it('bootstraps schema idempotently once and persists across fresh store instances', async () => {
    const fake = createFakeAdapter();
    const s1 = new ToolPolicyStore(fake.adapter);
    await s1.upsertPolicy('code-intel', 'mem_get', { visibility: 'hidden', outputMasking: 'strict', requireApproval: 'always' }, 'admin-1');
    expect(fake.ddlCalls.length).toBe(1);

    const s2 = new ToolPolicyStore(fake.adapter);
    const loaded = await s2.getEffectivePolicy('code-intel', 'mem_get');
    expect(loaded.visibility).toBe('hidden');
    expect(loaded.outputMasking).toBe('strict');
    expect(loaded.requireApproval).toBe('always');
    expect(loaded.updatedBy).toBe('admin-1');
    expect(loaded.isDefault).toBe(false);
  });

  it('caches within TTL and invalidates immediately on write-through upsert', async () => {
    let now = 1_000_000;
    const fake = createFakeAdapter();
    const store = new ToolPolicyStore(fake.adapter, { ttlMs: 30_000, now: () => now });

    await store.getEffectivePolicy('code-intel', 'mem_search');
    await store.getEffectivePolicy('code-intel', 'mem_search');
    expect(fake.getGetCalls()).toBe(1);

    // Advance past 30s TTL -> re-reads from DB
    now += 31_000;
    await store.getEffectivePolicy('code-intel', 'mem_search');
    expect(fake.getGetCalls()).toBe(2);

    // Upsert invalidates cache immediately
    await store.upsertPolicy('code-intel', 'mem_search', { outputMasking: 'strict' }, 'u1');
    const refreshed = await store.getEffectivePolicy('code-intel', 'mem_search');
    expect(refreshed.outputMasking).toBe('strict');
  });

  it('avoids composite cache key collisions when identifiers contain slashes (SEC-483-09)', async () => {
    const store = new ToolPolicyStore(null);
    await store.upsertPolicy('a/b', 'c', { visibility: 'hidden' }, 'admin');
    const p1 = await store.getEffectivePolicy('a/b', 'c');
    const p2 = await store.getEffectivePolicy('a', 'b/c');
    expect(p1.visibility).toBe('hidden');
    expect(p2.visibility).toBe('visible');
  });

  it('resets a policy back to effective default', async () => {
    const fake = createFakeAdapter();
    const store = new ToolPolicyStore(fake.adapter);
    await store.upsertPolicy('code-intel', 'mem_search', { outputMasking: 'none', visibility: 'hidden' }, 'admin');
    await store.resetPolicy('code-intel', 'mem_search');
    const p = await store.getEffectivePolicy('code-intel', 'mem_search');
    expect(p.isDefault).toBe(true);
    expect(p.visibility).toBe('visible');
    expect(p.outputMasking).toBe('pii-secrets');
  });

  it('upgrades shared RAM-only store when adapter is later attached (NEW-483-01)', async () => {
    setSharedToolPolicyStore(null);
    const ramFirst = getSharedToolPolicyStore();
    expect(ramFirst.hasAdapter()).toBe(false);
    // Warm cache with default policy while RAM-only
    await ramFirst.getEffectivePolicy('code-intel', 'mem_get');

    const fake = createFakeAdapter();
    const upgraded = getSharedToolPolicyStore(fake.adapter);
    expect(upgraded).toBe(ramFirst);
    expect(upgraded.hasAdapter()).toBe(true);

    await upgraded.upsertPolicy('code-intel', 'mem_get', { visibility: 'hidden', outputMasking: 'strict' }, 'admin-2');
    expect(fake.ddlCalls.length).toBe(1);
    const fresh = new ToolPolicyStore(fake.adapter);
    const persisted = await fresh.getEffectivePolicy('code-intel', 'mem_get');
    expect(persisted.visibility).toBe('hidden');
    expect(persisted.outputMasking).toBe('strict');
    expect(persisted.updatedBy).toBe('admin-2');
    setSharedToolPolicyStore(null);
  });
});
