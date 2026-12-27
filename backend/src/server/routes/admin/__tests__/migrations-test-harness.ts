/**
 * SA4E-479 FEAT-003 — shared harness of the Migrations route tests: an in-memory SQLite adapter
 * with the console + base tables, a recording AuditSink, a fake AdminContext and the route app.
 * The prod-classification scenarios inject a fake target / executor / context opener (the real
 * `sa4e_db` is NEVER touched — BR-07); the happy path runs the real executors on SQLite.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Hono } from 'hono';
import pino from 'pino';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import type { MigrationExecutor, PlanEffects } from '../../../../modules/memory/migrations/console/models/ExecutorContract.js';
import type { AuditActor, AuditSink } from '../../../../modules/memory/migrations/console/audit/MigrationAudit.js';
import type { MigrationDescriptor } from '../../../../modules/memory/migrations/console/models/MigrationDescriptor.js';
import type { TargetInfo } from '../../../../modules/memory/migrations/console/models/MigrationStatus.js';
import { ensureConsoleSchema } from '../../../../modules/memory/migrations/console/schema/ConsoleSchemaBootstrap.js';
import { SQLITE_BASE } from '../../../../modules/memory/migrations/console/executors/__tests__/exec-fixtures.js';
import type { AdminContext } from '../context.js';
import { createMigrationRoutes } from '../migrations.js';
import { createMigrationServices, type MigrationServicesDeps } from '../migrations-services.js';

/** One recorded audit entry. */
export interface AuditEntry { readonly actor: AuditActor; readonly action: string; readonly resourceId: string; readonly changes: string }

/** Auth modes of the fake AdminContext. */
export type AuthMode = 'admin' | 'none' | 'non-admin' | 'impersonating';

/** Harness knobs (everything not set uses the production wiring over the test SQLite). */
export interface HarnessOptions {
  readonly target?: TargetInfo;
  readonly optIn?: (isProduction: boolean) => boolean;
  readonly createExecutor?: (descriptor: MigrationDescriptor) => MigrationExecutor;
  readonly openContext?: MigrationServicesDeps['openContext'];
  readonly now?: () => number;
  readonly ssePollMs?: number;
  readonly auth?: AuthMode;
  readonly auditSink?: AuditSink;
}

/** A built harness: the route app, the services, the audit log and a cleanup function. */
export interface Harness {
  readonly app: Hono;
  readonly db: DatabaseAdapter;
  readonly services: ReturnType<typeof createMigrationServices>;
  readonly audits: AuditEntry[];
  readonly backupDir: string;
  cleanup(): Promise<void>;
}

/** In-memory SQLite with the console tables + the executor base tables. */
async function prepareDb(): Promise<DatabaseAdapter> {
  const db = new SqliteAdapter(':memory:');
  await db.connect();
  await ensureConsoleSchema(db);
  for (const ddl of SQLITE_BASE) await db.execAsync(ddl);
  await db.execAsync('CREATE TABLE knowledge_entries (id INTEGER PRIMARY KEY AUTOINCREMENT, archived INTEGER NOT NULL DEFAULT 0)');
  return db;
}

/** The services deps of the harness (production wiring + the test fakes). */
function serviceDeps(options: HarnessOptions, db: DatabaseAdapter, backupDir: string, audits: AuditEntry[]): MigrationServicesDeps {
  return {
    db, backupDir, auditSink: options.auditSink ?? recordingSink(audits),
    ...(options.now !== undefined ? { now: options.now } : {}),
    ...(options.ssePollMs !== undefined ? { ssePollMs: options.ssePollMs } : {}),
    ...(options.target ? { resolveTarget: async () => options.target as TargetInfo } : {}),
    ...(options.optIn ? { optInAllowed: options.optIn } : {}),
    ...(options.createExecutor ? { createExecutor: options.createExecutor } : {}),
    ...(options.openContext ? { openContext: options.openContext } : {}),
  };
}

/** Build a harness (call `cleanup()` in afterEach). */
export async function buildHarness(options: HarnessOptions = {}): Promise<Harness> {
  const db = await prepareDb();
  const backupDir = mkdtempSync(path.join(tmpdir(), 'sa4e-mig-'));
  const audits: AuditEntry[] = [];
  const services = createMigrationServices(serviceDeps(options, db, backupDir, audits));
  const app = new Hono();
  app.route('/', createMigrationRoutes(fakeContext(options.auth ?? 'admin'), services));
  return {
    app, db, services, audits, backupDir,
    cleanup: async () => { await db.disconnect(); rmSync(backupDir, { recursive: true, force: true }); },
  };
}

/** An AuditSink that records every entry in memory. */
export function recordingSink(audits: AuditEntry[]): AuditSink {
  return {
    write: async (actor, action, resourceId, changes) => { audits.push({ actor, action, resourceId, changes }); },
    lastEntryHash: async () => '0'.repeat(64),
  };
}

/** A fake AdminContext exposing only what the migrations routes use. */
export function fakeContext(mode: AuthMode): AdminContext {
  const user = { userId: 'u-admin', username: 'admin', ip: '127.0.0.1', impersonating: mode === 'impersonating' };
  const ctx = {
    logger: pino({ level: 'silent' }),
    requireAuth: async () => (mode === 'none' ? new Response('{}', { status: 401 }) : user),
    requirePermission: async () => (mode === 'non-admin' ? new Response('{}', { status: 403 }) : { roleData: {} }),
    getRequestProjectId: () => 'default',
  };
  return ctx as unknown as AdminContext;
}

/** A no-op context opener (fake-target scenarios: fake executors never touch `ctx.db`). */
export function fakeOpener(): MigrationServicesDeps['openContext'] {
  return async (target, env, signal) => ({
    ctx: { db: null as unknown as DatabaseAdapter, connection: null, env, target, signal },
    close: async () => undefined,
  });
}

/** A fake executor: empty plan, constant fingerprint, configurable results. */
export function fakeExecutor(overrides: Partial<MigrationExecutor> = {}): MigrationExecutor {
  const effects: PlanEffects = {
    statements: [], effectsChecksum: 'e'.repeat(64), changes: 0, warnings: [], ledgerSnapshot: [], report: {},
  };
  return {
    plan: async () => effects,
    apply: async () => ({ changes: 0, cancelled: false, report: {} }),
    verify: async () => ({ ok: true, status: 'applied' as const, report: {} }),
    status: async () => 'applied' as const,
    stateFingerprint: async () => 'f'.repeat(64),
    ...overrides,
  };
}

/** Request headers: Bearer auth + the mutating action header + JSON. */
export const ACTION_HEADERS: Record<string, string> = {
  Authorization: 'Bearer test-token', 'X-SA4E-Admin-Action': 'migrations', 'Content-Type': 'application/json',
};

/** One request against the harness app. */
export function req(app: Hono, method: string, url: string, body?: unknown, headers: Record<string, string> = ACTION_HEADERS): Promise<Response> {
  return app.request(url, { method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
}

/** The parsed JSON body of a response. */
export async function json(res: Response): Promise<Record<string, any>> {
  return res.json() as Promise<Record<string, any>>;
}