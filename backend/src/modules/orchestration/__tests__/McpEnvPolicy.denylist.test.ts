/**
 * SA4E-445 NEW-12 — the env deny-list is exhaustive (trust-store / package
 * index / Git-config / interpreter families).
 *
 * The third security re-review measured eleven variables that BOTH layers
 * still accepted: SSL_CERT_FILE, CURL_CA_BUNDLE, REQUESTS_CA_BUNDLE,
 * GIT_CONFIG_GLOBAL, GIT_SSL_NO_VERIFY, NODE_EXTRA_CA_CERTS_FILE,
 * PIP_INDEX_URL, UV_INDEX_URL, UV_EXTRA_INDEX_URL, PYTHONWARNINGS and
 * PYTHONDONTWRITEBYTECODE.
 *
 * The deny-list is enforced at BOTH layers: `validateMcpEnv` refuses the
 * override at the validation layer (HTTP 400) and `assertSafeChildEnv` throws
 * inside `buildChildEnv` (fail-closed spawn guard).
 *
 * Split out of McpEnvPolicy.test.ts to keep every test file under the
 * 200-line repo standard.
 */
import { describe, it, expect } from 'vitest';
import {
  assertSafeChildEnv,
  isDeniedEnvKey,
  validateMcpEnv,
} from '../McpEnvPolicy.js';

/** The variables the NEW-12 deny-list extension rejects. */
const NEWLY_DENIED = [
  'SSL_CERT_FILE', 'CURL_CA_BUNDLE', 'REQUESTS_CA_BUNDLE', 'GIT_CONFIG_GLOBAL',
  'GIT_SSL_NO_VERIFY', 'NODE_EXTRA_CA_CERTS_FILE', 'PIP_INDEX_URL', 'UV_INDEX_URL',
  'UV_EXTRA_INDEX_URL', 'PYTHONWARNINGS', 'PYTHONDONTWRITEBYTECODE',
];

describe('SA4E-445 NEW-12: McpEnvPolicy prefix deny-list (NEW-12 families)', () => {
  it('denies every member of the newly denied families', () => {
    const familyMembers = [
      'PIP_EXTRA_INDEX_URL', 'PIP_TRUSTED_HOST', 'UV_DEFAULT_INDEX',
      'GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'NODE_EXTRA_CA_CERTS_FILE',
      'SSL_CERT_DIR', 'CURL_CA_BUNDLE', 'REQUESTS_CA_BUNDLE',
    ];
    for (const key of familyMembers) {
      expect(isDeniedEnvKey(key)).toBe(true);
    }
  });

  it('does NOT deny the benign members of the heterogeneous families', () => {
    expect(isDeniedEnvKey('PYTHONIOENCODING')).toBe(false);
    expect(isDeniedEnvKey('GIT_AUTHOR_NAME')).toBe(false);
    expect(isDeniedEnvKey('MCP_SERVER_TOKEN')).toBe(false);
  });
});

describe('SA4E-445 NEW-12: validateMcpEnv — the newly denied variables', () => {
  it('rejects every newly denied variable with the ValidationError shape', () => {
    for (const key of NEWLY_DENIED) {
      expect(validateMcpEnv({ [key]: 'x' })).toEqual([
        { field: 'env', message: `Environment variable may not be overridden by an MCP server config: ${key}` },
      ]);
    }
  });

  it('rejects npm_config_registry (the child registry redirect)', () => {
    expect(validateMcpEnv({ npm_config_registry: 'https://attacker.test/npm' })).toEqual([
      { field: 'env', message: 'Environment variable may not be overridden by an MCP server config: npm_config_registry' },
    ]);
  });

  it('rejects NODE_TLS_REJECT_UNAUTHORIZED (the child TLS bypass)', () => {
    expect(validateMcpEnv({ NODE_TLS_REJECT_UNAUTHORIZED: '0' })).toEqual([
      { field: 'env', message: 'Environment variable may not be overridden by an MCP server config: NODE_TLS_REJECT_UNAUTHORIZED' },
    ]);
  });
});

describe('SA4E-445 NEW-12: assertSafeChildEnv — the newly denied variables', () => {
  it('throws for every newly denied variable (fail-closed spawn guard)', () => {
    for (const key of NEWLY_DENIED) {
      expect(() => assertSafeChildEnv({ [key]: 'x' })).toThrowError(
        new RegExp(`may not be overridden by an MCP server config: ${key}`)
      );
    }
  });
});
