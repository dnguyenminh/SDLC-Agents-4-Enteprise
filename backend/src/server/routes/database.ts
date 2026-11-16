/**
 * Database Configuration API routes.
 * Implements: SA4E-33, UC-1 through UC-6
 * SEC: All endpoints require authentication + CONFIG_EDIT permission (SEC-13).
 */

import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import type { Logger } from 'pino';
import type { ModuleRegistry } from '../../modules/ModuleRegistry.js';
import { DatabaseConfigService } from '../../database/config/DatabaseConfigService.js';
import { DatabaseAdapterFactory } from '../../database/factory/DatabaseAdapterFactory.js';
import { MigrationService, type MigrationProgress } from '../../database/migration/MigrationService.js';
import { validateSession } from '../../admin/db/sessions.js';
import { getUserPermissions } from '../../admin/admin-db.js';
import { validateExternalHostResolved } from '../middleware/url-validator.js';
import type { Context } from 'hono';
import { z } from 'zod';

const connectionSchema = z.object({
  engine: z.enum(['postgresql', 'mysql']),
  host: z.string().min(1),
  port: z.number().int().min(1).max(65535),
  username: z.string().min(1),
  password: z.string().min(1),
  database: z.string().min(1),
  ssl: z.boolean().default(false),
});

let activeMigration: MigrationService | null = null;

/** Require valid admin session. Returns null → caller must return 401. */
async function requireDatabaseAuth(c: Context): Promise<{ userId: string } | null> {
  const auth = c.req.header('Authorization') || '';
  const token = auth.replace('Bearer ', '').trim();
  if (!token) return null;
  return await validateSession(token) ?? null;
}

/**
 * SEC-13: session (401) + CONFIG_EDIT permission (403).
 * @returns a Response to short-circuit with, or null when authorized.
 */
async function guard(c: Context): Promise<Response | null> {
  const user = await requireDatabaseAuth(c);
  if (!user) return c.json({ error: 'Unauthorized' }, 401);
  const perms = await getUserPermissions(user.userId);
  if (!perms.some((p) => p.permissionId === 'CONFIG_EDIT')) {
    return c.json({ error: 'Forbidden: missing permission CONFIG_EDIT' }, 403);
  }
  return null;
}

/** SEC-13: uniform 400 for hosts that resolve to loopback/link-local/private ranges. */
function hostNotAllowed(c: Context): Response {
  return c.json({ success: false, error: { code: 'HOST_NOT_ALLOWED', message: 'Host is not allowed' } }, 400);
}

export function createDatabaseRoute(registry: ModuleRegistry, logger: Logger, dataDir: string): Hono {
  const app = new Hono();
  const configService = new DatabaseConfigService(dataDir);

  app.get('/api/admin/database/status', async (c) => {
    const deny = await guard(c); if (deny) return deny;
    try {
      const config = configService.load();
      return c.json({ success: true, data: { engine: config.activeEngine, status: 'connected', lastMigration: config.migration.lastMigration } });
    } catch (err) {
      return c.json({ success: false, error: { code: 'STATUS_ERROR', message: (err as Error).message } }, 500);
    }
  });

  app.post('/api/admin/database/test-connection', async (c) => {
    const deny = await guard(c); if (deny) return deny;
    const body = await c.req.json();
    const parsed = connectionSchema.safeParse(body);
    if (!parsed.success) return c.json({ success: false, error: { code: 'VALIDATION', message: parsed.error.message } }, 400);
    const { engine, host, port, username, password, database, ssl } = parsed.data;
    if (!(await validateExternalHostResolved(host)).valid) return hostNotAllowed(c);
    const adapter = DatabaseAdapterFactory.create({ engine, host, port, username, password, database, ssl });
    try {
      const start = Date.now();
      await adapter.connect();
      const version = await adapter.getVersion();
      const tables = await adapter.getTableNames();
      await adapter.disconnect();
      return c.json({ success: true, data: { connected: true, serverVersion: version, existingTables: tables.length, latencyMs: Date.now() - start } });
    } catch (err) {
      // SEC-13: detail stays server-side; one generic code so responses cannot be used to probe hosts/credentials.
      logger.warn({ err: (err as Error).message, engine }, '[database] test-connection failed');
      return c.json({ success: false, error: { code: 'CONN_ERROR', message: 'Connection failed. Check host, port and credentials.' } }, 400);
    }
  });

  app.post('/api/admin/database/migrate', async (c) => {
    const deny = await guard(c); if (deny) return deny;
    const body = await c.req.json();
    const parsed = connectionSchema.safeParse(body);
    if (!parsed.success) return c.json({ success: false, error: { code: 'VALIDATION', message: parsed.error.message } }, 400);
    if (activeMigration) return c.json({ success: false, error: { code: 'MIGRATION_ACTIVE', message: 'Already migrating' } }, 409);
    const { engine, host, port, username, password, database, ssl } = parsed.data;
    if (!(await validateExternalHostResolved(host)).valid) return hostNotAllowed(c);
    const source = DatabaseAdapterFactory.create(configService.getActiveConfig());
    try {
      await source.connect();
    } catch (err) {
      logger.error({ err: (err as Error).message }, '[database] migrate: cannot connect to source database');
      return c.json({ success: false, error: { code: 'SOURCE_CONNECT_FAILED', message: 'Cannot connect to the active source database' } }, 500);
    }
    return streamSSE(c, async (stream) => {
      const migration = new MigrationService(source, { engine, host, port, username, password, database, ssl }, configService,
        (ev: MigrationProgress) => { stream.writeSSE({ event: ev.phase === 'complete' ? 'complete' : 'progress', data: JSON.stringify(ev) }); }
      );
      activeMigration = migration;
      try {
        const result = await migration.migrate();
        stream.writeSSE({ event: result.success ? 'complete' : 'error', data: JSON.stringify(result) });
      } finally { activeMigration = null; await source.disconnect(); }
    });
  });

  app.post('/api/admin/database/migrate/cancel', async (c) => {
    const deny = await guard(c); if (deny) return deny;
    if (!activeMigration) return c.json({ success: false, error: { code: 'NO_MIGRATION', message: 'No active migration' } }, 400);
    activeMigration.cancel();
    return c.json({ success: true, data: { message: 'Cancel requested' } });
  });

  app.post('/api/admin/database/switch-to-sqlite', async (c) => {
    const deny = await guard(c); if (deny) return deny;
    try { configService.setActiveEngine('sqlite'); return c.json({ success: true, data: { message: 'Switched to SQLite' } }); }
    catch (err) { return c.json({ success: false, error: { code: 'CONFIG_WRITE_FAIL', message: (err as Error).message } }, 500); }
  });

  return app;
}
