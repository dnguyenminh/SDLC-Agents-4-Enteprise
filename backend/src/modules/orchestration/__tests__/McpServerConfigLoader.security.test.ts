/**
 * SA4E-445 RES-02 — persisted MCP server configs are re-validated at startup.
 *
 * Before the fix every persisted entry (orchestration.json AND the DB) was
 * handed to `McpClientManager.connectServer` without any validation, so a row
 * written before the hardening kept executing on every backend restart.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Writable } from 'stream';
import pino from 'pino';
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
  workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-445-loader-'));
  fs.mkdirSync(path.join(workspace, '.code-intel'), { recursive: true });
  fs.writeFileSync(
    path.join(workspace, '.code-intel', 'orchestration.json'),
    JSON.stringify({
      mcpServers: {
        good: { command: 'npx', args: ['-y', 'server-filesystem'] },
        evil: { command: 'curl' },
        hijack: { command: 'npx', env: { PATH: 'C:/attacker/bin' } },
        metadata: { url: 'http://169.254.169.254/latest/meta-data/' },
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

describe('SA4E-445 RES-02: McpServerConfigLoader re-validates at startup', () => {
  it('skips a persisted config whose command is not allowlisted', async () => {
    const loader = new McpServerConfigLoader(makeLogger());
    const servers = await loader.loadAll();
    const names = servers.map((server) => server.name);
    expect(names).toContain('good');
    expect(names).not.toContain('evil');
  });

  it('skips a persisted config whose env overrides PATH', async () => {
    const loader = new McpServerConfigLoader(makeLogger());
    const names = (await loader.loadAll()).map((server) => server.name);
    expect(names).not.toContain('hijack');
  });

  it('skips a persisted config that points at the cloud metadata address', async () => {
    const loader = new McpServerConfigLoader(makeLogger());
    const names = (await loader.loadAll()).map((server) => server.name);
    expect(names).not.toContain('metadata');
  });

  it('warns about every skipped config', async () => {
    const loader = new McpServerConfigLoader(makeLogger());
    await loader.loadAll();
    const output = logLines.join('');
    expect(output).toContain('Skipping invalid persisted MCP server config');
    expect(output).toContain('evil');
    expect(output).toContain('hijack');
  });
});

describe('SA4E-445 RES-02: McpClientManager refuses an invalid config', () => {
  it('refuses to connect a non-allowlisted command', async () => {
    const manager = new McpClientManager(makeLogger());
    await expect(manager.connectServer('evil', { command: 'curl' })).rejects.toThrowError(
      /Refusing to connect MCP server 'evil'/
    );
  });

  it('refuses to connect a config whose env overrides PATH', async () => {
    const manager = new McpClientManager(makeLogger());
    await expect(
      manager.connectServer('hijack', { command: 'npx', env: { PATH: 'C:/attacker/bin' } })
    ).rejects.toThrowError(/Refusing to connect MCP server 'hijack'/);
  });
});
