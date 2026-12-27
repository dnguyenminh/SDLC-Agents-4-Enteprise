import { describe, it, expect, vi } from 'vitest';
import { BUNDLED_MCP_SERVERS, seedBundledMcpServers } from '../seed-bundled-mcp-servers.js';

function makeFakeAdapter(existingNames: string[]) {
  const inserted: unknown[][] = [];
  const adapter = {
    getAsync: vi.fn(async (_sql: string, params: unknown[]) => {
      const name = String(params[0]);
      return existingNames.includes(name) ? { server_id: `existing-${name}` } : undefined;
    }),
    runAsync: vi.fn(async (_sql: string, params: unknown[]) => {
      inserted.push(params);
    }),
  };
  return { adapter: adapter as never, inserted };
}

describe('seedBundledMcpServers', () => {
  it('inserts both bundled stdio servers when binaries exist on PATH', async () => {
    const { adapter, inserted } = makeFakeAdapter([]);
    const res = await seedBundledMcpServers(adapter, {
      isAvailable: () => true,
      nowIso: '2026-12-28T00:00:00.000Z',
    });

    expect(res.inserted).toEqual(['markitdown', 'markdown-exporter-local']);
    expect(res.skippedExisting).toEqual([]);
    expect(res.skippedMissingBinary).toEqual([]);
    expect(inserted).toHaveLength(BUNDLED_MCP_SERVERS.length);
    expect(inserted[0]).toEqual([
      'mcp-bundled-markitdown', 'markitdown', 'stdio', null, 'markitdown-mcp',
      '[]', '{}', 0, '[]', '[]', '2026-12-28T00:00:00.000Z', '2026-12-28T00:00:00.000Z',
    ]);
    expect(inserted[1]).toEqual([
      'mcp-bundled-markdown-exporter-local', 'markdown-exporter-local', 'stdio', null,
      'markdown-exporter-mcp-local', '[]', '{}', 0, '[]', '[]',
      '2026-12-28T00:00:00.000Z', '2026-12-28T00:00:00.000Z',
    ]);
  });

  it('never overwrites existing rows (preserves local uvx or disabled overrides)', async () => {
    const { adapter, inserted } = makeFakeAdapter(['markitdown']);
    const res = await seedBundledMcpServers(adapter, { isAvailable: () => true });

    expect(res.skippedExisting).toEqual(['markitdown']);
    expect(res.inserted).toEqual(['markdown-exporter-local']);
    expect(inserted).toHaveLength(1);
  });

  it('skips servers whose bare executable is not available on PATH', async () => {
    const { adapter, inserted } = makeFakeAdapter([]);
    const res = await seedBundledMcpServers(adapter, {
      isAvailable: (cmd) => cmd === 'markitdown-mcp',
    });

    expect(res.inserted).toEqual(['markitdown']);
    expect(res.skippedMissingBinary).toEqual(['markdown-exporter-local']);
    expect(inserted).toHaveLength(1);
  });
});
