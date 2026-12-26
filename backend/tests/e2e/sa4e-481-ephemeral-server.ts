/**
 * SA4E-481: Ephemeral TCP HTTP server for Playwright E2E-UI & live fetch E2E-API.
 * Uses `makeTempDb()` SQLite on `127.0.0.1:0` — never touches prod `sa4e_db`.
 */
import { createHmac } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { serve, type ServerType } from '@hono/node-server';
import { Hono } from 'hono';
import { getJwtSecret } from '../../src/admin/db/jwt.js';
import { upsertKnowledgeEntry } from '../../src/modules/memory/engine/crud-upsert.js';
import { RefFinalizeService } from '../../src/modules/memory/refs/ref-finalize-service.js';
import { ensureRefIsolationSchema } from '../../src/modules/memory/refs/ref-isolation-schema-ensure.js';
import { MergeVerificationService, type GitRemoteVerifier } from '../../src/modules/memory/refs/ref-merge-verifier.js';
import { createStaticRoutes } from '../../src/server/routes/admin/static.js';
import { createKbRefsRoutes } from '../../src/server/routes/kb-refs-routes.js';
import { createV6SnapshotTables, seedRefPointer, seedSnapshot } from '../../src/__tests__/helpers/v6-snapshot-fixture.js';
import { makeTempDb, silentLogger, type TempDb } from '../../src/__tests__/sa4e-testkit.js';

export interface EphemeralEnv {
  baseUrl: string;
  tmp: TempDb;
  setRemoteMerged: (merged: boolean) => void;
  seedEntry: (opts: SeedEntryOpts) => Promise<number>;
  seedSnapshots: (projectId: string, refName: string) => Promise<void>;
  close: () => Promise<void>;
}

export interface SeedEntryOpts {
  refName: string | null;
  scope: string;
  source: string | null;
  content: string;
  userId?: string;
  archived?: number;
}

/** Sign an HS256 JWT using the backend JWT secret. */
export function signTestJwt(payload: Record<string, unknown>): string {
  const hdr = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const body = Buffer.from(JSON.stringify({ exp, ...payload })).toString('base64url');
  const sig = createHmac('sha256', getJwtSecret()).update(`${hdr}.${body}`).digest('base64url');
  return `${hdr}.${body}.${sig}`;
}

/** Mount lightweight admin shell API stubs so `/admin` renders without 404 console noise. */
function mountAdminStubs(app: Hono): void {
  app.get('/api/admin/stats', (c) => c.json({ kbEntries: 0, codeSymbols: 0, mcpServers: 0, recentActivity: [] }));
  app.get('/api/admin/kb/entries', (c) => c.json({ entries: [], total: 0 }));
  app.get('/api/admin/kb/promotions', (c) => c.json({ promotions: [] }));
  app.get('/api/admin/projects', (c) => c.json({ projects: [{ project_id: 'sa4e', display_name: 'SA4E' }] }));
  app.get('/auth/sso/providers', (c) => c.json({ providers: [] }));
}

function makeRemoteVerifier(getMerged: () => boolean): GitRemoteVerifier {
  return {
    verifyMerged: async () => (getMerged()
      ? { merged: true, mergeCommitSha: 'abcdef1234567890', mergedAt: '2026-12-27T00:00:00Z', prUrl: 'https://github.com/org/repo/pull/481' }
      : { merged: false }),
  };
}

async function seedEntryOnDb(tmp: TempDb, opts: SeedEntryOpts): Promise<number> {
  const db = tmp.engine.getAdapter();
  const id = await upsertKnowledgeEntry(db, {
    project_id: 'sa4e', ref_name: opts.refName, scope: opts.scope as any,
    source: opts.source ?? undefined, content: opts.content,
    summary: opts.content.slice(0, 32), type: 'DECISION', user_id: opts.userId ?? 'owner-1',
  });
  if (opts.archived) {
    await db.runAsync('UPDATE knowledge_entries SET archived = 1, archived_at = ? WHERE id = ?', ['2026-12-20T00:00:00Z', id]);
  }
  return id;
}

async function seedThreeSnapshots(tmp: TempDb, projectId: string, refName: string): Promise<void> {
  const db = tmp.engine.getAdapter();
  await seedSnapshot(db, { id: `${refName}-s1`, projectId, status: 'READY', createdAt: '2026-12-01T00:00:00Z' });
  await seedSnapshot(db, { id: `${refName}-s2`, projectId, status: 'READY', createdAt: '2026-12-02T00:00:00Z' });
  await seedSnapshot(db, { id: `${refName}-s3`, projectId, status: 'READY', createdAt: '2026-12-03T00:00:00Z' });
  await seedRefPointer(db, projectId, refName, `${refName}-s1`);
}

function listenOnRandomPort(app: Hono): Promise<{ server: ServerType; baseUrl: string }> {
  return new Promise((resolve) => {
    const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 0 }, (info) => {
      resolve({ server, baseUrl: `http://127.0.0.1:${(info as AddressInfo).port}` });
    });
  });
}

function closeServer(server: ServerType): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

/** Boot an isolated Hono server + SQLite temp DB for E2E tests. */
export async function startEphemeralServer(): Promise<EphemeralEnv> {
  let remoteMerged = true;
  const tmp = await makeTempDb();
  const db = tmp.engine.getAdapter();
  await createV6SnapshotTables(db);
  await ensureRefIsolationSchema(db);
  const app = new Hono();
  const logger = silentLogger();
  const finalizeSvc = new RefFinalizeService(db, new MergeVerificationService(makeRemoteVerifier(() => remoteMerged)));
  app.route('/', createStaticRoutes({ logger } as any));
  mountAdminStubs(app);
  app.route('/api/kb/refs', createKbRefsRoutes({ db, logger, finalizeService: finalizeSvc }));
  const { server, baseUrl } = await listenOnRandomPort(app);
  return {
    baseUrl, tmp,
    setRemoteMerged: (m) => { remoteMerged = m; },
    seedEntry: (opts) => seedEntryOnDb(tmp, opts),
    seedSnapshots: (pid, ref) => seedThreeSnapshots(tmp, pid, ref),
    close: async () => { await closeServer(server); await tmp.close(); },
  };
}
