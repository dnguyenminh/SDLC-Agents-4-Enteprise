#!/usr/bin/env node
/**
 * Drop orphan staging/retired databases left behind by an interrupted
 * db:uat:reset (for example when the process was killed during pg_restore).
 *
 * SAFE BY DEFAULT (same standard as db:uat:reset / db:uat:down):
 *   - `npm run db:uat:cleanup:orphans` (and the explicit `:plan` alias) only
 *     PRINTS the orphan databases it found — it never drops anything.
 *   - Dropping requires an explicit opt-in:
 *       DB_UAT_CLEANUP=1 npm run db:uat:cleanup:orphans
 *       npm run db:uat:cleanup:orphans:apply
 *       node scripts/db/uat-db-cleanup-orphans.mjs --apply
 *   - npm_config_* values are NEVER treated as authorisation: npm >= 11
 *     swallows flags passed after a single "--" (npm 11.12.0 verified: the
 *     script receives argv=[]), and a global .npmrc could set them by
 *     accident. They only trigger a warning and the script stays in PLAN mode.
 *
 * SCOPE: only databases whose names match the derived orphan allow-list are
 * candidates:
 *   <managed>_restore and <managed>_old
 *   where <managed> is one of MANAGED_DATABASES (sa4e_db_uat,
 *   sa4e_db_uat_scratch).
 * The live database from database.json (prod `sa4e_db`) is never a candidate
 * and is explicitly refused.
 *
 * IN-USE GUARD: a database that still has a backend connected (pg_stat_activity)
 * is REFUSED, never terminated — this script never kills another session's work.
 */
import {
  MANAGED_DATABASES,
  assertManagedName,
  assertNotLiveDatabase,
  databaseExists,
  dropDatabaseIfExists,
  execPsql,
  readUatConnection,
  retiredDatabase,
  stagingDatabase,
} from './uat-db-lib.mjs';

const NAME = 'db:uat:cleanup:orphans';
const TRUTHY = new Set(['1', 'true', 'yes', 'on']);

function resolveApply(argv, env) {
  const hasApplyFlag = argv.includes('--apply');
  const envApply = TRUTHY.has(String(env.DB_UAT_CLEANUP ?? '').toLowerCase());
  return {
    apply: hasApplyFlag || envApply,
    npmSwallowedApply: env.npm_config_apply === 'true',
  };
}

/**
 * Scope resolution.
 * - no --target and no DB_UAT_TARGET => scan every managed UAT target
 * - --target <db> / DB_UAT_TARGET=<db> => only that managed target
 * Anything outside MANAGED_DATABASES (for example the live prod database)
 * is refused.
 */
function resolveScope(argv, env) {
  const argIndex = argv.indexOf('--target');
  const raw = argIndex >= 0 ? argv[argIndex + 1] : env.DB_UAT_TARGET;
  if (raw === undefined || String(raw).trim() === '') {
    return [...MANAGED_DATABASES];
  }
  const target = String(raw).trim();
  if (!MANAGED_DATABASES.includes(target)) {
    throw new Error(
      `target "${target}" is not a managed UAT database — allowed targets: ${MANAGED_DATABASES.join(', ')}`,
    );
  }
  return [target];
}

/** Derived orphan allow-list: <managed>_restore and <managed>_old. */
function orphanCandidates(scope) {
  const names = [];
  for (const managed of scope) {
    names.push(stagingDatabase(managed));
    names.push(retiredDatabase(managed));
  }
  return names;
}

function activeConnections(conn, database) {
  const literal = database.replaceAll("'", "''");
  return Number(execPsql(
    conn, 'postgres',
    `select count(*) from pg_stat_activity where datname = '${literal}' and pid <> pg_backend_pid();`,
  ));
}

function databaseSize(conn, database) {
  const literal = database.replaceAll("'", "''");
  return execPsql(conn, 'postgres', `select pg_size_pretty(pg_database_size('${literal}'));`);
}

function printHeader(argv, env, mode) {
  console.log(
    `[${NAME}] argv: ${JSON.stringify(argv)} · env: DB_UAT_CLEANUP=${env.DB_UAT_CLEANUP ?? ''} ` +
    `DB_UAT_TARGET=${env.DB_UAT_TARGET ?? ''} · mode: ${mode.apply ? 'APPLY' : 'PLAN'}`,
  );
}

function printNpmWarning(mode) {
  if (!mode.npmSwallowedApply) return;
  console.warn(`[${NAME}] WARNING — npm swallowed --apply (npm 11 parses it as an npm config; the script never received it).`);
  console.warn(`[${NAME}] WARNING — staying in PLAN mode. Use one of:`);
  console.warn(`[${NAME}] WARNING —   npm run ${NAME}:apply`);
  console.warn(`[${NAME}] WARNING —   DB_UAT_CLEANUP=1 npm run ${NAME}`);
  console.warn(`[${NAME}] WARNING —   npm run ${NAME} -- -- --apply`);
}

function main() {
  const argv = process.argv.slice(2);
  const mode = resolveApply(argv, process.env);
  printHeader(argv, process.env, mode);
  printNpmWarning(mode);

  const conn = readUatConnection();

  let scope;
  try {
    scope = resolveScope(argv, process.env);
  } catch (error) {
    console.error(`[${NAME}] REFUSED — ${error instanceof Error ? error.message : String(error)}`);
    console.error(`[${NAME}] Nothing was changed. The live database ${conn.database} is never a candidate.`);
    process.exitCode = 1;
    return;
  }
  console.log(`[${NAME}] managed targets in scope: ${scope.join(', ')}`);

  const candidates = orphanCandidates(scope);
  console.log(`[${NAME}] orphan pattern candidates: ${candidates.join(', ')}`);

  const orphans = [];
  for (const name of candidates) {
    assertManagedName(name);
    assertNotLiveDatabase(conn, name);
    if (!databaseExists(conn, name)) continue;
    orphans.push({
      name,
      connections: activeConnections(conn, name),
      size: databaseSize(conn, name),
    });
  }

  if (orphans.length === 0) {
    console.log(`[${NAME}] no orphan databases found — nothing to do`);
    console.log(`[${NAME}] OK (${mode.apply ? 'APPLY' : 'PLAN'} mode, no changes)`);
    return;
  }

  console.log(`[${NAME}] orphan databases found: ${orphans.length}`);
  for (const orphan of orphans) {
    console.log(
      `  - ${orphan.name} | size=${orphan.size} | active_connections=${orphan.connections}`,
    );
  }

  if (!mode.apply) {
    console.log(`[${NAME}] PLAN — no database changes performed`);
    console.log(
      `[${NAME}] To drop them use an explicit opt-in: DB_UAT_CLEANUP=1 npm run ${NAME} | npm run ${NAME}:apply`,
    );
    return;
  }

  let dropped = 0;
  let refused = 0;
  for (const orphan of orphans) {
    if (orphan.connections > 0) {
      console.warn(
        `[${NAME}] REFUSED — ${orphan.name} has ${orphan.connections} active connection(s); ` +
        'not dropping it (no session was terminated)',
      );
      refused += 1;
      continue;
    }
    dropDatabaseIfExists(conn, orphan.name);
    if (databaseExists(conn, orphan.name)) {
      throw new Error(`failed to drop orphan database "${orphan.name}" — it still exists`);
    }
    console.log(`[${NAME}] dropped orphan database: ${orphan.name}`);
    dropped += 1;
  }
  console.log(
    `[${NAME}] OK — dropped=${dropped} refused_in_use=${refused} ` +
    `(live database ${conn.database} untouched)`,
  );
}

try {
  main();
} catch (error) {
  console.error(`[${NAME}] FAILED — ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
