/**
 * SA4E-445 NEW-09 — the OTHER credential carriers must never be read back.
 *
 * `config.env` is already masked (NEW-01), but a child MCP server also
 * receives its credentials through the URL userinfo, the command-line
 * arguments and the HTTP headers. Those carriers were returned VERBATIM by
 * the read APIs, so a read-only `MCP_ACCESS` holder could harvest every MCP
 * credential of the deployment.
 */
import { describe, it, expect } from 'vitest';
import {
  REDACTED_SECRET_VALUE,
  redactMcpArgs,
  redactMcpHeaders,
  redactMcpUrl,
} from '../McpSecretRedaction.js';

describe('SA4E-445 NEW-09: redactMcpUrl', () => {
  it('masks the userinfo password and keeps the host/path', () => {
    expect(redactMcpUrl('https://user:sup3rSecret@host.example/mcp')).toBe(
      `https://user:${REDACTED_SECRET_VALUE}@host.example/mcp`,
    );
  });

  it('keeps a URL without userinfo untouched', () => {
    expect(redactMcpUrl('https://host.example/mcp')).toBe('https://host.example/mcp');
  });

  it('keeps a username-only userinfo untouched (there is no password)', () => {
    expect(redactMcpUrl('https://user@host.example/mcp')).toBe('https://user@host.example/mcp');
  });

  it('never leaks the password', () => {
    expect(String(redactMcpUrl('https://user:sup3rSecret@host.example/mcp'))).not.toContain('sup3rSecret');
  });

  it('preserves undefined / null / empty', () => {
    expect(redactMcpUrl(undefined)).toBeUndefined();
    expect(redactMcpUrl(null)).toBeNull();
    expect(redactMcpUrl('')).toBe('');
  });
});

describe('SA4E-445 NEW-09: redactMcpArgs', () => {
  it('masks the value of every credential flag and keeps the flag', () => {
    const masked = redactMcpArgs([
      '--api-key=ARGSECRET', '--token=TOKENSECRET', '--secret=SECRETVALUE',
      '--password=PASSVALUE', '--pat=PATVALUE', '--auth=AUTHVALUE',
    ]);
    expect(masked).toEqual([
      '--api-key=***', '--token=***', '--secret=***',
      '--password=***', '--pat=***', '--auth=***',
    ]);
  });

  it('masks an Authorization / Bearer argument', () => {
    expect(redactMcpArgs(['Authorization: Bearer HEADERSECRET'])).toEqual(['Authorization: Bearer ***']);
    expect(redactMcpArgs(['Bearer TOKENSECRET'])).toEqual(['Bearer ***']);
  });

  it('masks a bare value that follows a credential flag', () => {
    expect(redactMcpArgs(['--api-key', 'ARGSECRET'])).toEqual(['--api-key', '***']);
  });

  it('does not mask a benign argument', () => {
    expect(redactMcpArgs(['-y', 'server-filesystem', '--verbose'])).toEqual([
      '-y', 'server-filesystem', '--verbose',
    ]);
  });

  it('never mutates the input array', () => {
    const args = ['--api-key=ARGSECRET'];
    redactMcpArgs(args);
    expect(args).toEqual(['--api-key=ARGSECRET']);
  });

  it('returns an empty list for a missing / malformed list', () => {
    expect(redactMcpArgs(undefined)).toEqual([]);
    expect(redactMcpArgs(null)).toEqual([]);
    expect(redactMcpArgs('nope' as unknown as string[])).toEqual([]);
  });
});

describe('SA4E-445 NEW-09: redactMcpHeaders', () => {
  it('masks every sensitive header value and keeps the header names', () => {
    const masked = redactMcpHeaders({
      Authorization: 'Bearer HEADERSECRET',
      'Proxy-Authorization': 'Basic PROXYSECRET',
      'X-Api-Key': 'KEYSECRET',
      Cookie: 'session=COOKIESECRET',
      'Set-Cookie': 'sid=COOKIESECRET',
      'X-Custom-Token': 'TOKENSECRET',
      'X-My-Secret': 'SECRETVALUE',
    });
    expect(masked).toEqual({
      Authorization: '***',
      'Proxy-Authorization': '***',
      'X-Api-Key': '***',
      Cookie: '***',
      'Set-Cookie': '***',
      'X-Custom-Token': '***',
      'X-My-Secret': '***',
    });
  });

  it('does not mask a benign header', () => {
    expect(redactMcpHeaders({ 'Content-Type': 'application/json' })).toEqual({
      'Content-Type': 'application/json',
    });
  });

  it('never mutates the input map', () => {
    const headers = { Authorization: 'Bearer HEADERSECRET' };
    redactMcpHeaders(headers);
    expect(headers.Authorization).toBe('Bearer HEADERSECRET');
  });

  it('returns an empty map for a missing / malformed map', () => {
    expect(redactMcpHeaders(undefined)).toEqual({});
    expect(redactMcpHeaders(null)).toEqual({});
    expect(redactMcpHeaders([] as unknown as Record<string, string>)).toEqual({});
  });
});
