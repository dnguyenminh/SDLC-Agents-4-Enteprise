/** Tests for the dev-only allowLocalhost opt-in of isAllowedDbHost (SEC-13 guard). */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { isAllowedDbHost } from '../shared.js';

describe('isAllowedDbHost allowLocalhost opt-in', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('blocks localhost by default', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    expect(await isAllowedDbHost('localhost')).toBe(false);
  });

  it.each(['localhost', '127.0.0.1', '::1', '[::1]'])('allows %s when opted in outside production', async (h) => {
    vi.stubEnv('NODE_ENV', 'development');
    expect(await isAllowedDbHost(h, true)).toBe(true);
  });

  it('ignores the opt-in in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(await isAllowedDbHost('localhost', true)).toBe(false);
    expect(await isAllowedDbHost('127.0.0.1', true)).toBe(false);
  });

  it('does not extend the opt-in to other internal addresses', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    expect(await isAllowedDbHost('10.0.0.5', true)).toBe(false);
    expect(await isAllowedDbHost('169.254.169.254', true)).toBe(false);
    expect(await isAllowedDbHost('localhost.evil.com', true)).toBe(false);
  });
});
