/**
 * SA4E-445 SEC-03 (MED-02) + RES-01 — stdio child processes must not inherit
 * the complete parent environment and must not accept loader/interpreter
 * overrides.
 *
 * The stdio transport used to copy every process.env entry into the child,
 * handing KB_TOKEN_SECRET, DATABASE_URL and provider keys to third-party MCP
 * servers. Only the documented safe keys plus the per-server overrides may
 * reach the child now; the HTTP/SSE transports stay untouched.
 *
 * RES-01: an override may never replace PATH or inject a loader variable
 * (NODE_OPTIONS, LD_PRELOAD, PYTHONSTARTUP, ...) — that would defeat the
 * command allowlist (a planted `node.exe` wins the bare-name lookup).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { buildChildEnv, isValidEnvKey, SAFE_ENV_KEYS } from '../child-env.js';
import { createTransport } from '../TransportFactory.js';

const SECRET_KEYS = ['KB_TOKEN_SECRET', 'DATABASE_URL'];
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const key of [...SECRET_KEYS, 'PATH', 'HOME', 'TEMP']) {
    saved[key] = process.env[key];
  }
  process.env.KB_TOKEN_SECRET = 'super-secret-value';
  process.env.DATABASE_URL = 'postgres://user:pw@localhost:5432/db';
});

afterEach(() => {
  for (const key of Object.keys(saved)) {
    const value = saved[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe('SA4E-445 SEC-03: buildChildEnv', () => {
  it('does not leak parent secrets into the child environment', () => {
    const env = buildChildEnv();
    expect(env.KB_TOKEN_SECRET).toBeUndefined();
    expect(env.DATABASE_URL).toBeUndefined();
  });

  it('forwards only the documented safe parent keys', () => {
    const env = buildChildEnv();
    for (const key of Object.keys(env)) {
      expect(SAFE_ENV_KEYS).toContain(key);
    }
  });

  it('does not forward NODE_PATH (a module-resolution loader variable)', () => {
    expect(SAFE_ENV_KEYS).not.toContain('NODE_PATH');
    expect(buildChildEnv().NODE_PATH).toBeUndefined();
  });

  it('preserves an explicit per-server override', () => {
    const env = buildChildEnv({ MCP_SERVER_TOKEN: 'child-token' });
    expect(env.MCP_SERVER_TOKEN).toBe('child-token');
  });

  it('rejects override keys that are not valid environment variable names', () => {
    expect(isValidEnvKey('GOOD_KEY')).toBe(true);
    expect(isValidEnvKey('BAD-KEY')).toBe(false);
    expect(() => buildChildEnv({ 'BAD-KEY': 'x' })).toThrowError(/Invalid environment variable name/);
  });
});

describe('SA4E-445 RES-01: buildChildEnv refuses loader / interpreter overrides', () => {
  it('throws when an override replaces PATH', () => {
    expect(() => buildChildEnv({ PATH: 'C:/attacker/bin' })).toThrowError(
      /may not be overridden by an MCP server config: PATH/
    );
  });

  it('throws for every denied loader variable', () => {
    const denied = ['NODE_OPTIONS', 'NODE_PATH', 'LD_PRELOAD', 'PYTHONSTARTUP', 'COMSPEC'];
    for (const key of denied) {
      expect(() => buildChildEnv({ [key]: 'x' })).toThrowError(
        new RegExp(`may not be overridden by an MCP server config: ${key}`)
      );
    }
  });

  it('keeps the parent PATH when no override is supplied', () => {
    expect(buildChildEnv().PATH).toBe(process.env.PATH);
  });
});

describe('SA4E-445 NEW-12: buildChildEnv refuses the newly denied variables', () => {
  it('throws for every newly denied variable (fail-closed spawn guard)', () => {
    const newlyDenied = [
      'SSL_CERT_FILE', 'CURL_CA_BUNDLE', 'REQUESTS_CA_BUNDLE', 'GIT_CONFIG_GLOBAL',
      'GIT_SSL_NO_VERIFY', 'NODE_EXTRA_CA_CERTS_FILE', 'PIP_INDEX_URL', 'UV_INDEX_URL',
      'UV_EXTRA_INDEX_URL', 'PYTHONWARNINGS', 'PYTHONDONTWRITEBYTECODE',
    ];
    for (const key of newlyDenied) {
      expect(() => buildChildEnv({ [key]: 'x' })).toThrowError(
        new RegExp(`may not be overridden by an MCP server config: ${key}`)
      );
    }
  });

  it('throws for the newly denied family prefixes', () => {
    for (const key of ['PIP_EXTRA_INDEX_URL', 'UV_DEFAULT_INDEX', 'GIT_CONFIG_COUNT', 'SSL_CERT_DIR']) {
      expect(() => buildChildEnv({ [key]: 'x' })).toThrowError(
        new RegExp(`may not be overridden by an MCP server config: ${key}`)
      );
    }
  });

  it('throws for npm_config_registry (the child registry redirect)', () => {
    expect(() => buildChildEnv({ npm_config_registry: 'https://attacker.test/npm' })).toThrowError(
      /may not be overridden by an MCP server config: npm_config_registry/
    );
  });

  it('throws for NODE_TLS_REJECT_UNAUTHORIZED (the child TLS bypass)', () => {
    expect(() => buildChildEnv({ NODE_TLS_REJECT_UNAUTHORIZED: '0' })).toThrowError(
      /may not be overridden by an MCP server config: NODE_TLS_REJECT_UNAUTHORIZED/
    );
  });
});

describe('SA4E-445 RES-01: a planted binary is never executed', () => {
  /** Copy the running node binary into a temp dir under an allowlisted name. */
  function plantNodeBinary(dir: string): string {
    const planted = path.join(dir, process.platform === 'win32' ? 'node.exe' : 'node');
    fs.copyFileSync(process.execPath, planted);
    return planted;
  }

  /** The MCP config must never be allowed to point PATH at the planted directory. */
  function expectPathOverrideRejected(dir: string, code: string): void {
    expect(() => createTransport('child', {
      command: 'node',
      args: ['-e', code],
      env: { PATH: dir },
    })).toThrowError(/may not be overridden by an MCP server config: PATH/);
  }

  it('does not run a planted node.exe when config.env overrides PATH', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-445-hijack-'));
    try {
      const planted = plantNodeBinary(dir);
      const marker = path.join(dir, 'HIJACK_OK.txt');
      const code = `require('fs').writeFileSync(${JSON.stringify(marker)},'HIJACK')`;
      // Sanity: the planted binary really runs, so a later marker would mean a hijack.
      const direct = spawnSync(planted, ['-e', code], { encoding: 'utf-8' });
      expect(direct.status).toBe(0);
      expect(fs.existsSync(marker)).toBe(true);
      fs.unlinkSync(marker);
      expectPathOverrideRejected(dir, code);
      // No child was spawned at all, so the planted binary never ran.
      expect(fs.existsSync(marker)).toBe(false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('SA4E-445 SEC-03: TransportFactory env handling', () => {
  it('gives the stdio transport only the safe env plus overrides', () => {
    const transport = createTransport('child', {
      command: 'npx',
      args: ['-y', 'server-filesystem'],
      env: { MCP_SERVER_TOKEN: 'child-token' },
    }) as StdioClientTransport;
    const params = (transport as unknown as { _serverParams: { env: Record<string, string> } })._serverParams;
    expect(params.env.KB_TOKEN_SECRET).toBeUndefined();
    expect(params.env.DATABASE_URL).toBeUndefined();
    expect(params.env.MCP_SERVER_TOKEN).toBe('child-token');
  });

  it('refuses to build a stdio transport whose env overrides PATH', () => {
    expect(() => createTransport('child', { command: 'npx', env: { PATH: 'C:/attacker/bin' } })).toThrowError(
      /may not be overridden by an MCP server config: PATH/
    );
  });

  it('leaves the HTTP/SSE transports unaffected', () => {
    const sse = createTransport('sse', { type: 'sse', url: 'http://127.0.0.1:9/sse' });
    expect(sse).toBeInstanceOf(SSEClientTransport);
    const http = createTransport('http', { type: 'httpStream', url: 'http://127.0.0.1:9/mcp' });
    expect(http).toBeInstanceOf(StreamableHTTPClientTransport);
  });
});
