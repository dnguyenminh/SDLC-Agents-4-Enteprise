/**
 * McpSecretPreserve.test.ts — regression tests ensuring PUT updates that echo
 * back the `***` redaction mask do not overwrite persisted MCP credentials.
 */

import { describe, expect, it } from 'vitest';
import {
  preserveRedactedArgs,
  preserveRedactedMap,
  preserveRedactedMcpSecrets,
  preserveRedactedUrl,
} from '../McpSecretPreserve.js';

describe('McpSecretPreserve', () => {
  it('preserves masked env values while allowing updates and deletions', () => {
    const existing = { GITHUB_TOKEN: 'ghp_real', OLD_KEY: 'old', MODE: 'dev' };
    const incoming = { GITHUB_TOKEN: '***', MODE: 'prod', NEW_KEY: '***' };
    expect(preserveRedactedMap(incoming, existing)).toEqual({
      GITHUB_TOKEN: 'ghp_real',
      MODE: 'prod',
      NEW_KEY: '***',
    });
  });

  it('preserves masked URL userinfo password only when target URL matches', () => {
    const existing = 'https://alice:s3cr3t@mcp.example.com/mcp?v=1';
    expect(preserveRedactedUrl('https://alice:***@mcp.example.com/mcp?v=1', existing)).toBe(existing);
    expect(preserveRedactedUrl('https://alice:***@evil.example.com/mcp?v=1', existing)).toBe(
      'https://alice:***@evil.example.com/mcp?v=1',
    );
    expect(preserveRedactedUrl('https://alice:rotated@mcp.example.com/mcp?v=1', existing)).toBe(
      'https://alice:rotated@mcp.example.com/mcp?v=1',
    );
  });

  it('preserves masked CLI args both for same-length and resized arrays', () => {
    const existing = ['--token', 'tok_real', '--api-key=key_real', '--host', 'localhost'];
    expect(preserveRedactedArgs(['--token', '***', '--api-key=***', '--host', 'example.com'], existing)).toEqual([
      '--token',
      'tok_real',
      '--api-key=key_real',
      '--host',
      'example.com',
    ]);
    expect(preserveRedactedArgs(['--verbose', '--token', '***', '--api-key=***'], existing)).toEqual([
      '--verbose',
      '--token',
      'tok_real',
      '--api-key=key_real',
    ]);
  });

  it('restores all carriers in a full MCP config patch', () => {
    const existing = {
      url: 'https://bot:pw@api.internal/mcp',
      args: ['--api-key=secret-1'],
      env: { API_TOKEN: 'real-token' },
      headers: { Authorization: 'Bearer real-bearer', 'X-App': 'sa4e' },
    };
    const incoming = {
      url: 'https://bot:***@api.internal/mcp',
      args: ['--api-key=***'],
      env: { API_TOKEN: '***' },
      headers: { Authorization: '***', 'X-App': 'sa4e-v2' },
    };
    expect(preserveRedactedMcpSecrets(incoming, existing)).toEqual({
      url: 'https://bot:pw@api.internal/mcp',
      args: ['--api-key=secret-1'],
      env: { API_TOKEN: 'real-token' },
      headers: { Authorization: 'Bearer real-bearer', 'X-App': 'sa4e-v2' },
    });
  });
});
