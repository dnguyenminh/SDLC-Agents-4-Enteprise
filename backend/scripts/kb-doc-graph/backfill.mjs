/**
 * backfill.mjs — SA4E-471 controlled doc-graph backfill (plan-first, like kb:vector:* / kb:chunk:*).
 *   npm run kb:docgraph:backfill:plan    -> read-only: what apply would insert, per strategy
 *   npm run kb:docgraph:backfill:apply   -> migration 011 (idempotent) + backfill (idempotent)
 * Connection: DATABASE_URL / PG* / the UAT credential store (same channels as the chunk CLI); optional
 * KB_DOCGRAPH_SCHEMA sets the search_path (UAT isolated schema). Guards: target database must equal
 * KB_CHUNK_TARGET_DB (default UAT); prod (sa4e_db) needs KB_CHUNK_ALLOW_PROD=1; apply also needs
 * KB_CHUNK_ALLOW_WRITE=1 and KB_CHUNK_BACKUP_VERIFIED=1. Report: --out <file> (JSON), else stdout.
 * SA4E-479: thin wrapper — the body is `runDocGraphCommand` in src/.../console/executors/docgraph.
 */
import { writeFileSync } from 'node:fs';
import { PostgresAdapter } from '../../src/database/adapters/PostgresAdapter.ts';
import { checkTargetDatabase } from '../../src/modules/memory/migrations/chunk/cli-contract.ts';
import { getGateFamily } from '../../src/modules/memory/migrations/console/guards/GateFamily.ts';
import {
  parseDocGraphArgs, runDocGraphCommand,
} from '../../src/modules/memory/migrations/console/executors/docgraph/docgraph-run.ts';
import { resolveSeedConnection } from '../kb-chunk-store/lib/kb-chunk-seed-guards.mjs';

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
const args = parseDocGraphArgs(process.argv.slice(2));
if (!args.mode) refuse('KB_DOCGRAPH_MODE_REQUIRED', 'pass --plan or --apply');
if (args.mode === 'apply') {
  // TDD D1: the same chunk-family write gate the admin console's check 13 runs.
  const g = getGateFamily('chunk').checkWrite(process.env);
  if (!g.ok) refuse(g.code, g.reason);
}
const { adapter, measured, schema } = await connect(process.env);
try {
  const out = await runDocGraphCommand(adapter, { mode: args.mode, projectId: args.projectId }, { database: measured, schema });
  if (args.out) writeFileSync(args.out, JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
} finally {
  await adapter.disconnect();
}
