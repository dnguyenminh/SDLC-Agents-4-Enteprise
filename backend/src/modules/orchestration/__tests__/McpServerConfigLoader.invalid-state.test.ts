/**
 * SA4E-445 NEW-06 — an invalid persisted server must be VISIBLE, not absent.
 *
 * The loader used to log "Skipping invalid persisted MCP server config" and
 * return null, so the entry never reached `McpClientManager.initializeAll()`
 * and never entered the state tracker: to an operator the server was MISSING
 * (not disabled, not errored) and the health coordinator never retried it.
 *
 * The loader now records the rejected entry (name + violated rules) and the
 * manager registers it with the explicit `invalid` state, so the status
 * surface shows it together with the violation summary.
 *
 * The DB source of the loader is stubbed: the shared admin DB may hold enabled
 * rows written by other test files, and a unit test must never spawn a real
 * MCP child process. The file-based discovery, the validation and the state
 * registration are the REAL components.
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Writable } from 'stream';
import pino from 'pino';

vi.mock('../McpServerConfigRepository.js', () => ({
  McpServerConfigRepository: { listEnabledServers: async () => [] },
}));

import { initAdapters } from '../../../admin/admin-db.js';
import { McpServerConfigLoader } from '../McpServerConfigLoader.js';
import { McpClientManager } from '../McpClientManager.js';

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

beforeAll(async () => {
  await initAdapters();
});

beforeEach(() => {
  logLines = [];
  workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-445-invalid-'));
  fs.mkdirSync(path.join(workspace, '.code-intel'), { recursive: true });
  fs.writeFileSync(
    path.join(workspace, '.code-intel', 'orchestration.json'),
    JSON.stringify({
      mcpServers: {
        evil: { command: 'curl' },
        hijack: { command: 'npx', env: { PATH: 'C:/attacker/bin' } },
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

describe('SA4E-445 NEW-06: the loader records the entries it rejected', () => {
  it('keeps loadAll() free of the rejected entry (the return type is unchanged)', async () => {
    const loader = new McpServerConfigLoader(makeLogger());
    const names = (await loader.loadAll()).map((server) => server.name);
    expect(names).not.toContain('evil');
    expect(names).not.toContain('hijack');
  });

  it('exposes every rejected entry with its violated rules', async () => {
    const loader = new McpServerConfigLoader(makeLogger());
    await loader.loadAll();
    const rejected = loader.getRejectedConfigs();
    expect(rejected.map((entry) => entry.name)).toEqual(['evil', 'hijack']);
    expect(rejected[0].violations).toContain('command');
  });

  it('keeps naming the server and the violated rules in the log', async () => {
    const loader = new McpServerConfigLoader(makeLogger());
    await loader.loadAll();
    const output = logLines.join('');
    expect(output).toContain('Skipping invalid persisted MCP server config');
    expect(output).toContain('evil');
    expect(output).toContain('Command is not in the allowed list');
  });
});

describe('SA4E-445 NEW-06: a rejected server is VISIBLE in the status surface', () => {
  it('registers the rejected server with the invalid state after initializeAll()', async () => {
    const manager = new McpClientManager(makeLogger());
    await manager.initializeAll();
    const statuses = manager.getServersStatus();
    const evil = statuses.find((entry) => entry.name === 'evil');
    expect(evil).toBeDefined();
    expect(evil?.state).toBe('invalid');
    expect(evil?.connected).toBe(false);
  });

  it('attaches the violation summary to the status entry', async () => {
    const manager = new McpClientManager(makeLogger());
    await manager.initializeAll();
    const evil = manager.getServersStatus().find((entry) => entry.name === 'evil');
    expect(evil?.lastError).toContain('Command is not in the allowed list');
  });

  it('never connects the rejected server', async () => {
    const manager = new McpClientManager(makeLogger());
    await manager.initializeAll();
    expect(manager.isServerConnected('evil')).toBe(false);
  });
});
