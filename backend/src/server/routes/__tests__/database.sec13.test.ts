/**
 * SEC-13 regression — database admin routes need CONFIG_EDIT and test-connection
 * must refuse loopback / link-local / RFC1918 hosts (SSRF).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Hono } from 'hono';

let perms: { permissionId: string; roleData: object }[] = [];
const connect = vi.fn();

// SEC-13 r3: hosts are DNS-resolved; keep tests offline with a public answer
vi.mock('node:dns/promises', () => ({ lookup: async () => [{ address: '8.8.8.8', family: 4 }] }));
vi.mock('../../../admin/db/sessions.js', () => ({
  validateSession: async (t: string) => (t === 'tok' ? { userId: 'u1' } : null),
}));
vi.mock('../../../admin/admin-db.js', () => ({ getUserPermissions: async () => perms }));
vi.mock('../../../database/factory/DatabaseAdapterFactory.js', () => ({
  DatabaseAdapterFactory: { create: () => ({ connect, disconnect: async () => {}, getVersion: async () => 'v', getTableNames: async () => [] }) },
}));
vi.mock('../../../database/config/DatabaseConfigService.js', () => ({
  DatabaseConfigService: class {
    getActiveConfig() { return { engine: 'postgresql' }; }
    setActiveEngine() {}
    load() { return { activeEngine: 'sqlite', migration: {} }; }
  },
}));

import { createDatabaseRoute } from '../database.js';

const logger = { warn: () => {}, error: () => {}, info: () => {}, debug: () => {} } as never;
const conn = (host: string) => ({ engine: 'postgresql', host, port: 5432, username: 'u', password: 'p', database: 'd' });

function post(path: string, body: unknown = {}): Promise<Response> {
  const app = createDatabaseRoute({} as never, logger, '.');
  return app.request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok' },
    body: JSON.stringify(body),
  });
}

describe('SEC-13: database routes authz + SSRF', () => {
  beforeEach(() => { perms = []; connect.mockReset(); connect.mockResolvedValue(undefined); });

  it.each(['/api/admin/database/test-connection', '/api/admin/database/migrate',
    '/api/admin/database/migrate/cancel', '/api/admin/database/switch-to-sqlite'])('403 without CONFIG_EDIT: %s', async (p) => {
    const res = await post(p, conn('db.example.com'));
    expect(res.status).toBe(403);
  });

  it.each(['169.254.169.254', '127.0.0.1', '10.0.0.5'])('400 for internal host %s', async (host) => {
    perms = [{ permissionId: 'CONFIG_EDIT', roleData: {} }];
    const res = await post('/api/admin/database/test-connection', conn(host));
    expect(res.status).toBe(400);
    expect(connect).not.toHaveBeenCalled();
  });

  it('connection failures return a generic error (no AUTH/TIMEOUT oracle, no raw message)', async () => {
    perms = [{ permissionId: 'CONFIG_EDIT', roleData: {} }];
    connect.mockRejectedValue(new Error('password authentication failed for user "u"'));
    const res = await post('/api/admin/database/test-connection', conn('db.example.com'));
    const body = await res.json() as any;
    expect(res.status).toBe(400);
    expect(body.error.code).toBe('CONN_ERROR');
    expect(JSON.stringify(body)).not.toMatch(/password authentication|AUTH_FAILED|CONN_TIMEOUT/);
  });

  it('migrate: source.connect() failure is reported, not thrown', async () => {
    perms = [{ permissionId: 'CONFIG_EDIT', roleData: {} }];
    connect.mockRejectedValue(new Error('boom'));
    const res = await post('/api/admin/database/migrate', conn('db.example.com'));
    expect(res.status).toBe(500);
    expect(((await res.json()) as any).error.code).toBe('SOURCE_CONNECT_FAILED');
  });
});
