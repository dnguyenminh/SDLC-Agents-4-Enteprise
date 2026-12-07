/**
 * SA4E-445 NEW-01 — the per-server `env` map must never be read back in clear.
 *
 * `config.env` holds the credentials of a child MCP server. The RES-01
 * deny-list protects the LOADER variables only — it does nothing to stop the
 * map being READ BACK over the API, where a read-only `MCP_ACCESS` holder
 * (e.g. the seeded `grp-dev`) could harvest every MCP credential.
 *
 * The READ model masks every value (`{ "GITHUB_TOKEN": "***" }`) while the
 * WRITE and SPAWN paths keep the real values.
 */
import { describe, it, expect } from 'vitest';
import { REDACTED_ENV_VALUE, redactMcpEnv, redactMcpServerConfig } from '../McpEnvRedaction.js';

describe('SA4E-445 NEW-01: redactMcpEnv', () => {
  it('masks every value and preserves every key', () => {
    const masked = redactMcpEnv({ GITHUB_TOKEN: 'ghp_secret', API_KEY: 'another-secret' });
    expect(Object.keys(masked)).toEqual(['GITHUB_TOKEN', 'API_KEY']);
    expect(masked.GITHUB_TOKEN).toBe(REDACTED_ENV_VALUE);
    expect(masked.API_KEY).toBe(REDACTED_ENV_VALUE);
  });

  it('never leaks the original value', () => {
    const masked = redactMcpEnv({ TOKEN: 'super-secret-value' });
    expect(JSON.stringify(masked)).not.toContain('super-secret-value');
  });

  it('does not mutate the input map', () => {
    const env = { TOKEN: 'secret' };
    redactMcpEnv(env);
    expect(env.TOKEN).toBe('secret');
  });

  it('returns an empty map for a missing or malformed env', () => {
    expect(redactMcpEnv(undefined)).toEqual({});
    expect(redactMcpEnv(null)).toEqual({});
    expect(redactMcpEnv([] as unknown as Record<string, string>)).toEqual({});
  });

  it('masks an empty value as well (the key is still disclosed)', () => {
    expect(redactMcpEnv({ EMPTY: '' })).toEqual({ EMPTY: REDACTED_ENV_VALUE });
  });
});

describe('SA4E-445 NEW-01: redactMcpServerConfig', () => {
  it('masks the env and keeps every other field unchanged', () => {
    const config = { name: 'srv', command: 'npx', args: ['-y', 'x'], env: { TOKEN: 'secret' } };
    const masked = redactMcpServerConfig(config);
    expect(masked.env).toEqual({ TOKEN: REDACTED_ENV_VALUE });
    expect(masked.command).toBe('npx');
    expect(masked.args).toEqual(['-y', 'x']);
    expect(config.env.TOKEN).toBe('secret');
  });

  it('produces an env map even when the config has none', () => {
    const masked = redactMcpServerConfig({ name: 'srv' });
    expect(masked.env).toEqual({});
  });
});
