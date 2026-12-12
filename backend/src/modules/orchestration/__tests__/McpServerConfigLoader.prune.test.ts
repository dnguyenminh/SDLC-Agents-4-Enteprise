/**
 * SA4E-445 NEW-14 — a server the policy refuses must not keep its
 * tool-proxy rows.
 *
 * The `mcp_tools` rows of a server are the PROXY surface of that server. When
 * the startup loader rejects a persisted entry, the stale proxy rows were left
 * behind, so a refused server kept advertising its tools through the search
 * surface.
 *
 * The pruning is FAIL-SAFE: a pruning failure is logged and never prevents
 * the OTHER servers from loading.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Writable } from 'stream';
import pino from 'pino';
import { initAdapters } from '../../../admin/admin-db.js';
import { McpServerConfigLoader } from '../McpServerConfigLoader.js';

/** Test switches: make the mcp_tools prune fail on demand. */
const state = vi.hoisted(() => ({ failPrune: false }));

/** An adapter whose `mcp_tools` prune always fails (the fail-safe case). */
function failingPruneAdapter(adapter: any): any {
  return new Proxy(adapter, {
    get(target, prop) {
      if (prop === 'runAsync') {
        return async (sql: string, params?: unknown[]) => {
          if (/DELETE FROM mcp_tools/.test(sql)) throw new Error('prune exploded');
          return target.runAsync(sql, params);
        };
      }
      const value = target[prop];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

vi.mock('../../../admin/admin-db.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../admin/admin-db.js')>();
  return {
    ...actual,
    getDbAdapter: () => {
      const adapter = actual.getDbAdapter();
      return state.failPrune ? failingPruneAdapter(adapter) : adapter;
    },
  };
});

const savedWorkspace = process.env.CODE_INTEL_WORKSPACE;
const savedDataDir = process.env.CODE_INTEL_DATA_DIR;

let workspace: string;
let logLines: string[];

function makeLogger(): pino.Logger {
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      logLines.push(chunk.toString());
      callback();
    },
  });
  return pino({ level: 'warn' }, stream);
}

/** Insert a proxy row owned by `server` (the stale row of a refused server). */
async function insertProxyRow(name: string, server: string): Promise<void> {
  const { getDbAdapter } = await import('../../../admin/admin-db.js');
  await getDbAdapter().runAsync(
    `INSERT INTO mcp_tools (name, description, schema_json, category, server)
     VALUES (?, ?, '{}', ?, ?)`,
    [name, `tool of ${server}`, server, server],
  );
}

/** The proxy rows owned by `server`. */
async function proxyRows(server: string): Promise<string[]> {
  const { getDbAdapter } = await import('../../../admin/admin-db.js');
  const rows = await getDbAdapter().allAsync<{ name: string }>(
    'SELECT name FROM mcp_tools WHERE server = ?', [server],
  );
  return rows.map((row) => row.name);
}

beforeAll(async () => {
  await initAdapters();
});

beforeEach(async () => {
  state.failPrune = false;
  logLines = [];
  workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-445-prune-'));
  fs.mkdirSync(path.join(workspace, '.code-intel'), { recursive: true });
  fs.writeFileSync(
    path.join(workspace, '.code-intel', 'orchestration.json'),
    JSON.stringify({
      mcpServers: {
        good: { command: 'npx', args: ['-y', 'server-filesystem'] },
        evil: { command: 'curl' },
      },
    }),
  );
  process.env.CODE_INTEL_WORKSPACE = workspace;
  process.env.CODE_INTEL_DATA_DIR = '.code-intel';
});

afterAll(() => {
  if (savedWorkspace === undefined) delete process.env.CODE_INTEL_WORKSPACE;
  else process.env.CODE_INTEL_WORKSPACE = savedWorkspace;
  if (savedDataDir === undefined) delete process.env.CODE_INTEL_DATA_DIR;
  else process.env.CODE_INTEL_DATA_DIR = savedDataDir;
});

describe('SA4E-445 NEW-14: a rejected server loses its stale tool-proxy rows', () => {
  it('prunes the proxy rows of the rejected server', async () => {
    await insertProxyRow('prune-stale-evil', 'evil');
    await insertProxyRow('prune-keep-other', 'other');
    const loader = new McpServerConfigLoader(makeLogger());
    const names = (await loader.loadAll()).map((server) => server.name);
    expect(names).not.toContain('evil');
    expect(await proxyRows('evil')).toEqual([]);
    expect(await proxyRows('other')).toEqual(['prune-keep-other']);
  });

  it('keeps loading the other servers when the pruning fails', async () => {
    await insertProxyRow('prune-fail-evil', 'evil');
    state.failPrune = true;
    const loader = new McpServerConfigLoader(makeLogger());
    const names = (await loader.loadAll()).map((server) => server.name);
    expect(names).toContain('good');
    expect(logLines.join('')).toContain('Failed to prune the stale tool-proxy rows');
  });
});
