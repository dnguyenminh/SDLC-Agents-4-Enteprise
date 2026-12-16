#!/usr/bin/env node
/**
 * Drop ONLY the dedicated UAT database. This is destructive and therefore
 * requires --yes. The live production database name is read from
 * backend/.code-intel/database.json and is rejected as a target.
 */
import {
  UAT_DATABASE,
  assertSeparateSourceDatabase,
  execPsql,
  quoteIdent,
  readUatConnection,
} from './uat-db-lib.mjs';

function main() {
  const confirmed = process.argv.includes('--yes');
  const conn = readUatConnection();
  assertSeparateSourceDatabase(conn);

  if (!confirmed) {
    console.warn(`[db:uat:down] REFUSED — dropping ${UAT_DATABASE} requires --yes`);
    console.warn(`[db:uat:down] Live database ${conn.database} is never a target.`);
    return;
  }

  const target = quoteIdent(UAT_DATABASE);
  execPsql(
    conn,
    'postgres',
    `select pg_terminate_backend(pid) from pg_stat_activity
     where datname = '${UAT_DATABASE}' and pid <> pg_backend_pid();`,
  );
  execPsql(conn, 'postgres', `drop database if exists ${target};`);
  console.log(`[db:uat:down] OK — dropped ${UAT_DATABASE}; ${conn.database} was not touched`);
}

try {
  main();
} catch (error) {
  console.error(`[db:uat:down] FAILED — ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
