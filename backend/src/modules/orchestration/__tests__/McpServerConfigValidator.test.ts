/**
 * SA4E-445 RES-02 — ONE shared validator for every MCP server config path.
 *
 * The command allowlist used to be enforced on a single write path; the
 * SA4E-215 CRUD, the admin CRUD and the startup loader all wrote / loaded
 * configs without it. This module is the single source of truth.
 */
import { describe, it, expect } from 'vitest';
import {
  assertConnectableMcpServerConfig,
  decodeStoredMcpConfig,
  formatMcpConfigViolations,
  validateMcpServerConfig,
} from '../McpServerConfigValidator.js';

describe('SA4E-445 RES-02: validateMcpServerConfig', () => {
  it('requires either a url or a command', () => {
    expect(validateMcpServerConfig({})).toEqual([
      { field: 'url/command', message: 'Either url or command is required' },
    ]);
  });

  it('rejects a command outside the allowlist', () => {
    expect(validateMcpServerConfig({ command: 'curl' })).toEqual([
      { field: 'command', message: 'Command is not in the allowed list' },
    ]);
  });

  it('rejects a denied env override', () => {
    const violations = validateMcpServerConfig({ command: 'npx', env: { PATH: 'C:/attacker/bin' } });
    expect(violations).toEqual([
      { field: 'env', message: 'Environment variable may not be overridden by an MCP server config: PATH' },
    ]);
  });

  it('rejects an internal url', () => {
    expect(validateMcpServerConfig({ url: 'http://169.254.169.254/latest/meta-data/' })).toHaveLength(1);
  });

  it('accepts a valid stdio config', () => {
    expect(validateMcpServerConfig({ command: 'npx', args: ['-y', 'server-filesystem'] })).toEqual([]);
  });
  it('accepts a valid http config', () => {
    expect(validateMcpServerConfig({ url: 'https://example.test/mcp', type: 'httpStream' })).toEqual([]);
  });

  it('formats the violations into a one-line summary', () => {
    const summary = formatMcpConfigViolations(validateMcpServerConfig({ command: 'curl' }));
    expect(summary).toBe('command: Command is not in the allowed list');
  });
});

describe('SA4E-445 NEW-07: validateMcpServerConfig — an ambiguous transport is rejected', () => {
  it('rejects a config that carries BOTH a url and a command', () => {
    expect(validateMcpServerConfig({ url: 'https://example.test/mcp', command: 'npx' })).toContainEqual({
      field: 'url/command',
      message: 'Only one of url or command may be set',
    });
  });

  it('rejects the ambiguous config even when both transports are individually valid', () => {
    const violations = validateMcpServerConfig({
      url: 'https://example.test/mcp',
      command: 'npx',
      args: ['-y', 'server-filesystem'],
    });
    expect(violations).toHaveLength(1);
    expect(violations[0].field).toBe('url/command');
  });

  it('still accepts a config that carries only one transport', () => {
    expect(validateMcpServerConfig({ url: 'https://example.test/mcp' })).toEqual([]);
    expect(validateMcpServerConfig({ command: 'npx' })).toEqual([]);
  });
});

describe('SA4E-445: validateMcpServerConfig — args shape (fail closed)', () => {
  it('rejects args that are not an array', () => {
    expect(validateMcpServerConfig({ command: 'npx', args: {} as unknown as string[] })).toEqual([
      { field: 'args', message: 'Arguments must be an array of strings' },
    ]);
  });

  it('rejects a non-string argument with one violation per bad element', () => {
    expect(validateMcpServerConfig({ command: 'npx', args: ['-y', 1 as unknown as string] })).toEqual([
      { field: 'args', message: 'Arguments must be strings' },
    ]);
  });

  it('never throws on a malformed args (a client mistake is never a 500)', () => {
    expect(() => validateMcpServerConfig({ command: 'npx', args: 'x' as unknown as string[] })).not.toThrow();
  });
});

describe('SA4E-445: validateMcpServerConfig — env shape (fail closed)', () => {
  it('rejects env that is not a plain object', () => {
    expect(validateMcpServerConfig({ command: 'npx', env: [] as unknown as Record<string, string> })).toEqual([
      { field: 'env', message: 'Environment overrides must be an object of string values' },
    ]);
  });

  it('rejects a non-string env value with the spawn-guard wording', () => {
    expect(validateMcpServerConfig({ command: 'npx', env: { TOKEN: 123 as unknown as string } })).toEqual([
      { field: 'env', message: 'Environment variable value must be a string: TOKEN' },
    ]);
  });

  it('never throws on a malformed env (a client mistake is never a 500)', () => {
    expect(() => validateMcpServerConfig({ command: 'npx', env: 7 as unknown as Record<string, string> })).not.toThrow();
  });
});

describe('SA4E-445 RES-02: assertConnectableMcpServerConfig', () => {
  it('does not throw for a valid config', () => {
    expect(() => assertConnectableMcpServerConfig('ok', { command: 'npx' })).not.toThrow();
  });

  it('throws for an invalid config (defence in depth before spawning)', () => {
    expect(() => assertConnectableMcpServerConfig('evil', { command: 'curl' })).toThrowError(
      /Refusing to connect MCP server 'evil'/
    );
  });
});

describe('SA4E-445 RES-02: decodeStoredMcpConfig', () => {
  it('decodes the JSON columns of a persisted row', () => {
    const decoded = decodeStoredMcpConfig({
      url: 'https://example.test/mcp',
      command: 'npx',
      args: '["-y","server-filesystem"]',
      env: '{"MCP_SERVER_TOKEN":"t"}',
    });
    expect(decoded.url).toBe('https://example.test/mcp');
    expect(decoded.command).toBe('npx');
    expect(decoded.args).toEqual(['-y', 'server-filesystem']);
    expect(decoded.env).toEqual({ MCP_SERVER_TOKEN: 't' });
  });

  it('falls back to empty values for missing or broken columns', () => {
    const decoded = decodeStoredMcpConfig({ url: null, command: '', args: 'not-json', env: '[1,2]' });
    expect(decoded.url).toBeUndefined();
    expect(decoded.command).toBeUndefined();
    expect(decoded.args).toEqual([]);
    expect(decoded.env).toEqual({});
  });
});
