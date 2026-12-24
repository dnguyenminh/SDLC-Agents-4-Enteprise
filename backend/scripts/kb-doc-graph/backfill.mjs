/**
 * backfill.mjs — SA4E-471 controlled doc-graph backfill (plan-first, like kb:vector:* / kb:chunk:*).
 *   npm run kb:docgraph:backfill:plan    -> read-only: what apply would insert, per strategy
 *   npm run kb:docgraph:backfill:apply   -> migration 011 (idempotent) + backfill (idempotent)
 * Connection: DATABASE_URL / PG* / the UAT credential store (same channels as the chunk CLI); optional
 * KB_DOCGRAPH_SCHEMA sets the search_path (UAT isolated schema). Guards: target database must equal
 * KB_CHUNK_TARGET_DB (default UAT); prod (sa4e_db) needs KB_CHUNK_ALLOW_PROD=1; apply also needs
 * KB_CHUNK_ALLOW_WRITE=1 and KB_CHUNK_BACKUP_VERIFIED=1. Report: --out <file> (JSON), else stdout.
 */
import { writeFileSync } from 'node:fs';
import { PostgresAdapter } from '../../src/database/adapters/PostgresAdapter.ts';
import { checkTargetDatabase, checkWriteGuards } from '../../src/modules/memory/migrations/chunk/cli-contract.ts';
import { applyKbGraphMigration011 } from '../../src/modules/memory/migrations/011-kb-graph-unique-index.ts';
import { runDocGraphBackfill } from '../../src/modules/memory/doc-graph/DocGraphBackfill.ts';
import { resolveSeedConnection } from '../kb-chunk-store/lib/kb-chunk-seed-guards.mjs';

/** Parse the CLI flags. */
function parseArgs(argv) {
  const mode = argv.includes('--apply') ? 'apply' : argv.includes('--plan') ? 'plan' : null;
  const outIdx = argv.indexOf('--out');
  const project = argv.indexOf('--project');
  return { mode, out: outIdx >= 0 ? argv[outIdx + 1] : null, projectId: project >= 0 ? argv[project + 1] : undefined };
}
/** Refuse with a machine-readable code and exit 2 (zero writes). */
function refuse(code, reason) {
  console.error(JSON.stringify({ refused: code, reason }));
  process.exit(2);
}
/** Connect and check the measured database against the guards. */
async function connect(env) {
  const schema = (env.KB_DOCGRAPH_SCHEMA ?? '').trim();
  const adapter = new PostgresAdapter({ ...resolveSeedConnection(env), ...(schema ? { searchPath: `${schema},public` } : {}) });
  await adapter.connect();
  const measured = (await adapter.getAsync('SELECT current_database() AS db'))?.db;
  const guard = checkTargetDatabase(env, measured);
  if (!guard.ok) { await adapter.disconnect(); refuse(guard.code, guard.reason); }
  // A missing schema would silently fall through the search_path to public: refuse instead.
  if (schema && !(await adapter.getAsync('SELECT 1 AS x FROM pg_namespace WHERE nspname = ?', [schema]))) {
    await adapter.disconnect();
    refuse('KB_DOCGRAPH_SCHEMA_MISSING', `schema ${schema} does not exist`);
  }
  return { adapter, measured, schema: schema || 'public' };
}
const args = parseArgs(process.argv.slice(2));
if (!args.mode) refuse('KB_DOCGRAPH_MODE_REQUIRED', 'pass --plan or --apply');
if (args.mode === 'apply') {
  const g = checkWriteGuards(process.env);
  if (!g.ok) refuse(g.code, g.reason);
}
const { adapter, measured, schema } = await connect(process.env);
try {
  const migration = args.mode === 'apply' ? await applyKbGraphMigration011(adapter) : null;
  const report = await runDocGraphBackfill(adapter, { mode: args.mode, projectId: args.projectId });
  const edges = Number((await adapter.getAsync('SELECT COUNT(*) AS cnt FROM knowledge_graph_edges'))?.cnt ?? 0);
  const out = { database: measured, schema, migration011: migration, ...report, edgesInTable: edges, at: new Date().toISOString() };
  if (args.out) writeFileSync(args.out, JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
} finally {
  await adapter.disconnect();
}
