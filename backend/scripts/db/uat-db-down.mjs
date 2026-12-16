#!/usr/bin/env node
/**
 * Drop a managed UAT database (sa4e_db_uat, or sa4e_db_uat_scratch for tests).
 *
 * SAFE BY DEFAULT — without `--yes` (or DB_UAT_DOWN=1) this script only warns
 * and exits 0. The live database from database.json (prod `sa4e_db`) is never
 * a target.
 *
 * Argument channels (npm >= 11 swallows `--flag` after a single `--`):
 *   - env (primary, npm-safe): DB_UAT_DOWN=1, DB_UAT_TARGET=<db>
 *   - argv (secondary):         node scripts/db/uat-db-down.mjs --yes
 *   - package.json aliases:     npm run db:uat:down:apply
 * For npm >= 11 the compatible inline form is `npm run db:uat:down -- -- --yes`.
 */
import {
  assertManagedName,
  assertNotLiveDatabase,
  databaseExists,
  dropDatabaseIfExists,
  printInvocation,
  printNpmFlagWarning,
  readUatConnection,
  resolveTarget,
  resolveYes,
} from './uat-db-lib.mjs';

function main() {
  const argv = process.argv.slice(2);
  const mode = resolveYes(argv);
  printInvocation('db:uat:down');
  printNpmFlagWarning('db:uat:down', mode);

  const conn = readUatConnection();
  const target = resolveTarget(argv);
  assertManagedName(target);
  assertNotLiveDatabase(conn, target);

  if (!mode.confirmed) {
    console.warn(`[db:uat:down] REFUSED — dropping ${target} requires --yes (or DB_UAT_DOWN=1)`);
    console.warn(`[db:uat:down] Live database ${conn.database} is never a target.`);
    console.warn(`[db:uat:down] Nothing was changed. Use: npm run db:uat:down:apply`);
    return;
  }

  if (!databaseExists(conn, target)) {
    console.log(`[db:uat:down] OK — database "${target}" does not exist; nothing to drop`);
    return;
  }

  dropDatabaseIfExists(conn, target);
  console.log(`[db:uat:down] OK — dropped ${target}; ${conn.database} was not touched`);
}

try {
  main();
} catch (error) {
  console.error(`[db:uat:down] FAILED — ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
