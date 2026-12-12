/**
 * SA4E-445 SEC-02 (HIGH-01) — stdio MCP command allowlist.
 *
 * A stdio MCP server spawns a child process. These tests pin the allowlist
 * contract: only explicitly allowed executables, never a path, never a shell
 * metacharacter, never a second shell.
 */
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  ALLOWED_COMMANDS_ENV,
  DEFAULT_ALLOWED_COMMANDS,
  parseAllowedCommands,
  validateMcpCommand,
} from '../McpCommandAllowlist.js';
import { McpConfigService, ConfigError } from '../McpConfigService.js';

const originalEnv = process.env[ALLOWED_COMMANDS_ENV];

afterEach(() => {
  if (originalEnv === undefined) delete process.env[ALLOWED_COMMANDS_ENV];
  else process.env[ALLOWED_COMMANDS_ENV] = originalEnv;
});

describe('SA4E-445 SEC-02: McpCommandAllowlist', () => {
  it('falls back to the safe default allowlist when the env var is unset', () => {
    delete process.env[ALLOWED_COMMANDS_ENV];
    expect(parseAllowedCommands()).toEqual([...DEFAULT_ALLOWED_COMMANDS]);
    expect(DEFAULT_ALLOWED_COMMANDS).toEqual(['npx', 'uvx', 'node', 'python']);
  });

  it('accepts an allowlisted command with harmless args', () => {
    expect(validateMcpCommand('npx', ['-y', '@modelcontextprotocol/server-filesystem'])).toEqual([]);
  });

  it('rejects a command outside the allowlist', () => {
    expect(validateMcpCommand('curl')).toEqual([
      { field: 'command', message: 'Command is not in the allowed list' },
    ]);
  });

  it('rejects absolute paths and any path separator', () => {
    expect(validateMcpCommand('/bin/sh')[0]).toEqual({
      field: 'command',
      message: 'Command must be a bare executable name without path separators',
    });
    expect(validateMcpCommand('cmd.exe')[0].message).toBe('Command is not in the allowed list');
    expect(validateMcpCommand('C:\\Windows\\System32\\cmd.exe')[0].message).toContain('path separators');
  });

  it('rejects shell metacharacters in the command', () => {
    expect(validateMcpCommand('npx;whoami')[0]).toEqual({
      field: 'command',
      message: 'Command must not contain shell metacharacters',
    });
  });

  it('rejects shell metacharacters in args', () => {
    expect(validateMcpCommand('npx', ['pkg && curl'])).toEqual([
      { field: 'args', message: 'Arguments must not contain shell metacharacters' },
    ]);
  });

  it('rejects args that invoke another shell', () => {
    expect(validateMcpCommand('npx', ['-c', 'whoami'])).toEqual([
      { field: 'args', message: 'Arguments must not invoke another shell' },
    ]);
    expect(validateMcpCommand('python', ['bash'])).toEqual([
      { field: 'args', message: 'Arguments must not invoke another shell' },
    ]);
  });

  it('rejects interpreter inline-eval flags', () => {
    for (const flag of ['-e', '--eval', '-p', '--print']) {
      expect(validateMcpCommand('node', [flag, 'process.exit'])).toEqual([
        { field: 'args', message: 'Arguments must not use an interpreter inline-eval flag' },
      ]);
    }
  });

  it('keeps python -c rejected as a shell invocation', () => {
    expect(validateMcpCommand('python', ['-c', 'import os'])).toEqual([
      { field: 'args', message: 'Arguments must not invoke another shell' },
    ]);
  });

  it('does not block python module mode (-m) or node --require (-r)', () => {
    expect(validateMcpCommand('python', ['-m', 'mcp_server'])).toEqual([]);
    expect(validateMcpCommand('node', ['--require', './setup.js'])).toEqual([]);
    expect(validateMcpCommand('node', ['-r', './setup.js'])).toEqual([]);
  });

  it('honours the operator-managed SDLC_MCP_ALLOWED_COMMANDS env var', () => {
    process.env[ALLOWED_COMMANDS_ENV] = 'python3, my-runner';
    expect(parseAllowedCommands()).toEqual(['python3', 'my-runner']);
    expect(validateMcpCommand('python3')).toEqual([]);
    expect(validateMcpCommand('npx')[0].message).toBe('Command is not in the allowed list');
  });
});

describe('SA4E-445 SEC-02: McpConfigService command validation', () => {
  let service: McpConfigService;

  beforeEach(() => {
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-445-cfg-'));
    service = new McpConfigService(workspace, '.code-intel');
  });

  it('rejects a non-allowlisted command with a 400 ConfigError', () => {
    expect(() => service.addServer('evil', { command: 'curl' })).toThrowError(ConfigError);
    try {
      service.addServer('evil', { command: 'curl' });
    } catch (err) {
      const configError = err as ConfigError;
      expect(configError.statusCode).toBe(400);
      expect(configError.validationErrors).toEqual([
        { field: 'command', message: 'Command is not in the allowed list' },
      ]);
    }
  });

  it('rejects /bin/sh and cmd.exe', () => {
    expect(() => service.addServer('sh', { command: '/bin/sh' })).toThrowError(ConfigError);
    expect(() => service.addServer('cmd', { command: 'cmd.exe' })).toThrowError(ConfigError);
  });

  it('accepts an allowlisted command and persists it', () => {
    service.addServer('files', { command: 'npx', args: ['-y', 'server-filesystem'] });
    const stored = service.getServer('files');
    expect(stored?.command).toBe('npx');
    expect(stored?.args).toEqual(['-y', 'server-filesystem']);
  });

  it('keeps url-based servers unaffected', () => {
    service.addServer('remote', { url: 'https://example.test/mcp', type: 'httpStream' });
    expect(service.getServer('remote')?.url).toBe('https://example.test/mcp');
  });

  it('rejects a config.env that overrides PATH (RES-01)', () => {
    expect(() => service.addServer('hijack', { command: 'npx', env: { PATH: 'C:/attacker/bin' } })).toThrowError(ConfigError);
    try {
      service.addServer('hijack', { command: 'npx', env: { PATH: 'C:/attacker/bin' } });
    } catch (err) {
      const configError = err as ConfigError;
      expect(configError.statusCode).toBe(400);
      expect(configError.validationErrors).toEqual([
        { field: 'env', message: 'Environment variable may not be overridden by an MCP server config: PATH' },
      ]);
    }
  });

  it('rejects an internal url (RES-04)', () => {
    expect(() => service.addServer('metadata', { url: 'http://169.254.169.254/latest/meta-data/' })).toThrowError(ConfigError);
  });
});
