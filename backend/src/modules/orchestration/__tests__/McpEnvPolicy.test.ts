/**
 * SA4E-445 RES-01 — loader / interpreter deny-list for per-server MCP env.
 *
 * A per-server `config.env` map is applied ON TOP of the safe parent
 * environment. Without a deny-list an override can replace PATH (so a planted
 * `node.exe` wins the bare-executable lookup) or inject a loader variable
 * (NODE_OPTIONS, LD_PRELOAD, PYTHONSTARTUP, ...) that runs attacker code
 * inside the allowlisted interpreter.
 */
import { describe, it, expect } from 'vitest';
import {
  MCP_ENV_DENYLIST,
  MCP_ENV_DENY_PREFIXES,
  assertSafeChildEnv,
  isDeniedEnvKey,
  validateMcpEnv,
} from '../McpEnvPolicy.js';

const DENIED_SAMPLES = [
  'PATH',
  'PATHEXT',
  'NODE_OPTIONS',
  'NODE_PATH',
  'LD_PRELOAD',
  'LD_LIBRARY_PATH',
  'DYLD_INSERT_LIBRARIES',
  'DYLD_LIBRARY_PATH',
  'PYTHONSTARTUP',
  'PYTHONPATH',
  'PYTHONHOME',
  'PERL5LIB',
  'RUBYOPT',
  'RUBYLIB',
  'COMSPEC',
  'SHELL',
  'BASH_ENV',
  'ENV',
  'CDPATH',
  'JAVA_TOOL_OPTIONS',
  '_JAVA_OPTIONS',
  // SA4E-445 NEW-05: the deny-list is not exhaustive — these six were
  // measured as "accepted by both layers" by the second security re-review.
  'NODE_TLS_REJECT_UNAUTHORIZED',
  'NODE_EXTRA_CA_CERTS',
  'PYTHONEXECUTABLE',
  'PYTHONINSPECT',
  'NODE_REPL_EXTERNAL_MODULE',
  'LD_AUDIT',
  // SA4E-445 NEW-12: the deny-list was STILL not exhaustive — these eleven were
  // measured as "accepted by both layers" by the third security re-review.
  'SSL_CERT_FILE',
  'CURL_CA_BUNDLE',
  'REQUESTS_CA_BUNDLE',
  'GIT_CONFIG_GLOBAL',
  'GIT_SSL_NO_VERIFY',
  'NODE_EXTRA_CA_CERTS_FILE',
  'PIP_INDEX_URL',
  'UV_INDEX_URL',
  'UV_EXTRA_INDEX_URL',
  'PYTHONWARNINGS',
  'PYTHONDONTWRITEBYTECODE',
];

describe('SA4E-445 RES-01: McpEnvPolicy deny-list', () => {
  it('denies every documented loader / interpreter variable', () => {
    for (const key of DENIED_SAMPLES) {
      expect(isDeniedEnvKey(key)).toBe(true);
    }
  });

  it('exposes the full deny-list as a public constant', () => {
    expect([...MCP_ENV_DENYLIST].sort()).toEqual([...DENIED_SAMPLES].sort());
  });

  it('matches the deny-list case-insensitively (Windows env vars)', () => {
    expect(isDeniedEnvKey('path')).toBe(true);
    expect(isDeniedEnvKey('Node_Options')).toBe(true);
  });

  it('allows an ordinary per-server variable', () => {
    expect(isDeniedEnvKey('MCP_SERVER_TOKEN')).toBe(false);
    expect(validateMcpEnv({ MCP_SERVER_TOKEN: 'child-token' })).toEqual([]);
  });
});

describe('SA4E-445 NEW-05: McpEnvPolicy prefix deny-list (npm_config_* family)', () => {
  it('denies every npm_config_* member', () => {
    for (const key of ['npm_config_registry', 'npm_config_//', 'npm_config_prefix', 'NPM_CONFIG_USERCONFIG']) {
      expect(isDeniedEnvKey(key)).toBe(true);
    }
  });

  it('exposes the prefix list as a public constant', () => {
    // SA4E-445 NEW-12: the prefix list grew with the trust-store / package-index
    // / Git-config families (the order is the documented order).
    expect([...MCP_ENV_DENY_PREFIXES]).toEqual([
      'NPM_CONFIG_',
      'PIP_',
      'UV_',
      'GIT_CONFIG_',
      'NODE_EXTRA_CA_CERTS',
      'SSL_CERT_',
      'CURL_CA_',
      'REQUESTS_CA_',
    ]);
  });

  it('matches the prefix deny-list case-insensitively', () => {
    expect(isDeniedEnvKey('Npm_Config_Registry')).toBe(true);
    expect(isDeniedEnvKey('pip_index_url')).toBe(true);
    expect(isDeniedEnvKey('uv_extra_index_url')).toBe(true);
    expect(isDeniedEnvKey('git_config_global')).toBe(true);
    expect(isDeniedEnvKey('ssl_cert_dir')).toBe(true);
  });

  it('does not deny an unrelated variable that merely starts with npm', () => {
    expect(isDeniedEnvKey('npm_home')).toBe(false);
    expect(isDeniedEnvKey('NPM_TOKEN')).toBe(false);
  });
});

describe('SA4E-445 RES-01: validateMcpEnv (config-validation layer)', () => {
  it('rejects a PATH override with the ValidationError shape', () => {
    expect(validateMcpEnv({ PATH: 'C:/attacker/bin' })).toEqual([
      { field: 'env', message: 'Environment variable may not be overridden by an MCP server config: PATH' },
    ]);
  });

  it('rejects NODE_OPTIONS, LD_PRELOAD and PYTHONSTARTUP overrides', () => {
    for (const key of ['NODE_OPTIONS', 'LD_PRELOAD', 'PYTHONSTARTUP']) {
      expect(validateMcpEnv({ [key]: 'x' })).toEqual([
        { field: 'env', message: `Environment variable may not be overridden by an MCP server config: ${key}` },
      ]);
    }
  });

  it('reports every denied key of a multi-key override', () => {
    const violations = validateMcpEnv({ PATH: 'a', NODE_PATH: 'b', SAFE: 'c' });
    expect(violations).toHaveLength(2);
    expect(violations.map((v) => v.message)).toContain(
      'Environment variable may not be overridden by an MCP server config: PATH'
    );
    expect(violations.map((v) => v.message)).toContain(
      'Environment variable may not be overridden by an MCP server config: NODE_PATH'
    );
  });

  it('rejects a malformed environment variable name', () => {
    expect(validateMcpEnv({ 'BAD-KEY': 'x' })).toEqual([
      { field: 'env', message: 'Invalid environment variable name: BAD-KEY' },
    ]);
  });

  it('accepts an undefined env map', () => {
    expect(validateMcpEnv(undefined)).toEqual([]);
  });
});

describe('SA4E-445: validateMcpEnv — non-string value (fail closed)', () => {
  it('rejects a non-string value with the spawn-guard wording', () => {
    expect(validateMcpEnv({ TOKEN: 123 as unknown as string })).toEqual([
      { field: 'env', message: 'Environment variable value must be a string: TOKEN' },
    ]);
  });
});

describe('SA4E-445 RES-01: assertSafeChildEnv (fail-closed spawn guard)', () => {
  it('throws for a denied key', () => {
    expect(() => assertSafeChildEnv({ PATH: 'C:/attacker/bin' })).toThrowError(
      /may not be overridden by an MCP server config: PATH/
    );
  });

  it('throws for a malformed key or a non-string value', () => {
    expect(() => assertSafeChildEnv({ 'BAD-KEY': 'x' })).toThrowError(/Invalid environment variable name/);
    expect(() => assertSafeChildEnv({ KEY: 1 as unknown as string })).toThrowError(/must be a string/);
  });

  it('accepts a safe override', () => {
    expect(() => assertSafeChildEnv({ MCP_SERVER_TOKEN: 'child-token' })).not.toThrow();
  });

  it('throws for npm_config_registry and NODE_TLS_REJECT_UNAUTHORIZED', () => {
    expect(() => assertSafeChildEnv({ npm_config_registry: 'https://attacker.test/npm' })).toThrowError(
      /may not be overridden by an MCP server config: npm_config_registry/
    );
    expect(() => assertSafeChildEnv({ NODE_TLS_REJECT_UNAUTHORIZED: '0' })).toThrowError(
      /may not be overridden by an MCP server config: NODE_TLS_REJECT_UNAUTHORIZED/
    );
  });
});
