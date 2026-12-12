/**
 * SEC-13 round 2 — REAL admin database routes (admin/database.ts + database/engine-routes.ts):
 * host SSRF validation on test-connection / validate-schema / migrate / switch,
 * generic errors (no raw message / error-code oracle), zod validation on switch.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Hono } from 'hono';

const connect = vi.fn();
const create = vi.fn();
const setActiveEngine = vi.fn();
const logError = vi.fn();

// SEC-13 r3: hosts are DNS-resolved; keep tests offline with a public answer
vi.mock('node:dns/promises', () => ({ lookup: async () => [{ address: '8.8.8.8', family: 4 }] }));
vi.mock('../../../../database/factory/DatabaseAdapterFactory.js', () => ({
  DatabaseAdapterFactory: {
    create: (...a: unknown[]) => { create(...a); return { connect, disconnect: async () => {}, getVersion: async () => 'v', getTableNames: async () => [] }; },
  },
}));
vi.mock('../../../../database/config/DatabaseConfigService.js', () => ({
  DatabaseConfigService: class {
    setActiveEngine(...a: unknown[]) { return setActiveEngine(...a); }
    load() { return { activeEngine: 'sqlite', engines: { sqlite: {} }, migration: {} }; }
  },
}));
vi.mock('../../../../admin/db/core.js', () => ({ resetAdminDb: () => {}, initAdapters: async () => {} }));

import { createDatabaseRoutes } from '../database.js';

const ctx = {
  requireAuth: async () => ({ userId: 'u1' }),
  requirePermission: async () => ({ roleData: {} }),
  logger: { warn: () => {}, error: logError, info: () => {}, debug: () => {} },
  registry: null,
} as never;

const conn = (host: string) => ({ engine: 'postgresql', host, port: 5432, username: 'u', password: 'p', database: 'd' });
function post(path: string, body: unknown): Promise<Response> {
  const app = new Hono();
  app.route('/', createDatabaseRoutes(ctx));
  return app.request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}
const ROUTES = ['test-connection', 'validate-schema', 'migrate', 'switch'].map((r) => `/api/admin/database/${r}`);
const BAD_HOSTS = ['127.0.0.1', '169.254.169.254', '10.0.0.5', 'localhost', '::1', '::ffff:7f00:1', 'fd00::1', '100.64.0.1'];

describe('SEC-13 r2: real admin database routes', () => {
  beforeEach(() => { connect.mockReset(); connect.mockResolvedValue(undefined); create.mockClear(); setActiveEngine.mockClear(); logError.mockClear(); });

  describe.each(ROUTES)('%s', (route) => {
    it.each(BAD_HOSTS)('rejects internal host %s (400, no adapter/config touched)', async (host) => {
      const res = await post(route, conn(host));
      expect(res.status).toBe(400);
      expect(create).not.toHaveBeenCalled();
      expect(connect).not.toHaveBeenCalled();
      expect(setActiveEngine).not.toHaveBeenCalled();
    });
  });

  it.each(['/api/admin/database/test-connection', '/api/admin/database/validate-schema'])('%s: failure is generic, detail only in server log', async (route) => {
    connect.mockRejectedValue(new Error('password authentication failed for user "u" ECONNREFUSED'));
    const res = await post(route, conn('db.example.com'));
    const text = await res.text();
    expect(res.status).toBe(400);
    expect(JSON.parse(text).error.code).toBe('CONN_ERROR');
    expect(text).not.toMatch(/password authentication|ECONNREFUSED|AUTH_FAILED|CONN_TIMEOUT|DB_NOT_FOUND/);
    expect(logError).toHaveBeenCalled();
  });

  it.each([['auth failed', 'AUTH_FAILED'], ['timeout', 'CONN_TIMEOUT'], ['Unknown database x', 'DB_NOT_FOUND']])('test-connection: "%s" gives same code as any failure', async (msg) => {
    connect.mockRejectedValue(new Error(msg));
    const res = await post('/api/admin/database/test-connection', conn('db.example.com'));
    expect(((await res.json()) as any).error.code).toBe('CONN_ERROR');
  });

  it('switch: invalid body is rejected by schema (400 VALIDATION), config untouched', async () => {
    const res = await post('/api/admin/database/switch', { engine: 'postgresql', host: 123, port: 'x' });
    expect(res.status).toBe(400);
    expect(((await res.json()) as any).error.code).toBe('VALIDATION');
    expect(setActiveEngine).not.toHaveBeenCalled();
  });

  it('switch: unknown engine value is rejected', async () => {
    const res = await post('/api/admin/database/switch', { ...conn('db.example.com'), engine: 'mongodb' });
    expect(res.status).toBe(400);
    expect(setActiveEngine).not.toHaveBeenCalled();
  });

  it('switch: failure returns generic SWITCH_FAIL without raw message', async () => {
    setActiveEngine.mockImplementation(() => { throw new Error('EACCES /secret/path'); });
    const res = await post('/api/admin/database/switch', conn('db.example.com'));
    const text = await res.text();
    expect(res.status).toBe(500);
    expect(JSON.parse(text).error.code).toBe('SWITCH_FAIL');
    expect(text).not.toContain('EACCES');
    expect(logError).toHaveBeenCalled();
  });

  it('switch: public host passes validation and switches', async () => {
    setActiveEngine.mockImplementation(() => undefined);
    const res = await post('/api/admin/database/switch', conn('db.example.com'));
    expect(res.status).toBe(200);
    expect(setActiveEngine).toHaveBeenCalledTimes(1);
  });

  it('switch: sqlite still works without connection fields', async () => {
    setActiveEngine.mockImplementation(() => undefined);
    const res = await post('/api/admin/database/switch', { engine: 'sqlite' });
    expect(res.status).toBe(200);
  });
});
