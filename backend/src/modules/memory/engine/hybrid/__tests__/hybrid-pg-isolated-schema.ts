/**
 * SA4E-459 Wave A (A5) — PostgreSQL harness for the hybrid gate on the UAT database.
 * Every run owns a schema `sa4e_459_gate_<uuid>` (never `public`, never prod `sa4e_db`),
 * builds the memory schema + chunk migrations 010/020 + graph_nodes inside it and drops
 * it CASCADE on teardown. Connection comes from the same sources as the 467 fixture
 * (TEST_PG_URL / DATABASE_URL / UAT credential store); credentials are never printed.
 */
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { PostgresAdapter } from '../../../../../database/adapters/PostgresAdapter.js';
import { ensurePostgresMemorySchema } from '../../../../../database/schema-registry/ensure-postgres-memory.js';
import { recreateFtsInfrastructure } from '../../../../../database/migration/fts-recreation.js';
import { applyChunkMigration } from '../../../migrations/010-add-knowledge-chunk.js';
import { applyChunkMigration020 } from '../../../migrations/020-add-knowledge-chunk-project-id.js';
import { resolvePgTarget } from '../../../vector/__tests__/pg-fixture.js';

/** Only schemas with this prefix are ever dropped. */
export const GATE_SCHEMA_PREFIX = 'sa4e_459_gate_';
const OPTS = { appliedBy: 'hybrid-gate', backupRef: 'isolated-schema' };

export interface HybridPgHarness {
  schema: string;
  database: string;
  adapter: PostgresAdapter;
  cleanup: () => Promise<void>;
}

const GRAPH_NODES_DDL = `CREATE TABLE IF NOT EXISTS graph_nodes (
  entry_id TEXT PRIMARY KEY, label TEXT NOT NULL DEFAULT '', type TEXT NOT NULL DEFAULT 'DOCUMENT',
  tier TEXT NOT NULL DEFAULT 'SHARED', project_id TEXT NOT NULL DEFAULT '',
  x REAL NOT NULL DEFAULT 0, y REAL NOT NULL DEFAULT 0, z REAL NOT NULL DEFAULT 0,
  level INTEGER NOT NULL DEFAULT 2, cluster_id TEXT DEFAULT NULL, created_at TEXT NOT NULL DEFAULT ''
)`;

function toClient(t: Awaited<ReturnType<typeof resolvePgTarget>>): pg.Client {
  if (t?.connectionString) return new pg.Client({ connectionString: t.connectionString });
  return new pg.Client({ host: t?.host, port: t?.port, user: t?.user, password: t?.password, database: t?.database });
}

/**
 * Create the isolated schema and the hybrid tables.
 * Returns `{ skipReason }` only when no PG target is configured; a configured but
 * unreachable target throws (never a silent pass).
 */
export async function setupHybridPg(): Promise<HybridPgHarness | { skipReason: string }> {
  let target: Awaited<ReturnType<typeof resolvePgTarget>> = null;
  try { target = await resolvePgTarget(); } catch { return { skipReason: 'no PostgreSQL target configured (TEST_PG_URL / DATABASE_URL / UAT store)' }; }
  if (!target) return { skipReason: 'no PostgreSQL target configured' };
  const admin = toClient(target);
  await admin.connect();
  const schema = `${GATE_SCHEMA_PREFIX}${randomUUID().replace(/-/g, '')}`;
  await admin.query(`CREATE SCHEMA "${schema}"`);
  const adapter = await connectAdapter(target, schema, admin);
  return { schema, database: String(target.database ?? ''), adapter, cleanup: makeCleanup(adapter, admin, schema) };
}

async function connectAdapter(target: NonNullable<Awaited<ReturnType<typeof resolvePgTarget>>>, schema: string, admin: pg.Client): Promise<PostgresAdapter> {
  const url = target.connectionString ? new URL(target.connectionString) : null;
  const adapter = new PostgresAdapter({
    host: url?.hostname ?? target.host!, port: url ? Number(url.port || 5432) : target.port!,
    username: url ? decodeURIComponent(url.username) : target.user!,
    password: url ? decodeURIComponent(url.password) : target.password!,
    database: url ? url.pathname.replace(/^\//, '') : target.database!,
    ssl: false,
    // `public` stays in the path so the pgvector `vector` extension type resolves.
    searchPath: `${schema},public`, pool: { min: 1, max: 4 },
  });
  try {
    await adapter.connect();
    await buildHybridSchema(adapter);
  } catch (err) {
    await makeCleanup(adapter, admin, schema)();
    throw err;
  }
  return adapter;
}

/** Memory base tables + PG FTS (tsvector, read by the BM25 leg) + chunk migrations 010/020 + graph_nodes. */
async function buildHybridSchema(adapter: PostgresAdapter): Promise<void> {
  await ensurePostgresMemorySchema(adapter);
  await recreateFtsInfrastructure(adapter);
  await applyChunkMigration(adapter, OPTS);
  await applyChunkMigration020(adapter, OPTS);
  await adapter.execAsync(GRAPH_NODES_DDL);
}

function makeCleanup(adapter: PostgresAdapter, admin: pg.Client, schema: string) {
  return async () => {
    if (!schema.startsWith(GATE_SCHEMA_PREFIX)) throw new Error(`refusing to drop schema ${schema}`);
    await adapter.disconnect();
    try { await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); } finally { await admin.end(); }
  };
}
