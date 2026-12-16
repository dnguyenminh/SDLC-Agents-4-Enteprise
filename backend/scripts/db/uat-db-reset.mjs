#!/usr/bin/env node
/**
 * Reset ONLY sa4e_db_uat from a verified production custom-format dump.
 *
 * Safety model:
 * - source dump path and UAT database name are explicit;
 * - the live production database from database.json is never a restore target;
 * - --dry-run is read-only and prints the exact plan;
 * - the target schema and vector extension are dropped/recreated before restore.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  BACKEND_ROOT,
  DEFAULT_SOURCE_DUMP,
  UAT_DATABASE,
  assertSeparateSourceDatabase,
  containerPathFor,
  execDocker,
  execPgRestore,
  execPsql,
  readUatConnection,
  removeContainerFile,
} from './uat-db-lib.mjs';

function parseArgs(argv) {
  const options = { dryRun: false, source: path.join(BACKEND_ROOT, 'backups', DEFAULT_SOURCE_DUMP) };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') options.dryRun = true;
    else if (arg === '--source') {
      i += 1;
      if (!argv[i]) throw new Error('--source requires a file path');
      options.source = path.resolve(argv[i]);
    } else throw new Error(`Unknown argument: ${arg}`);
  }
  return options;
}

function printPlan(conn, options) {
  console.log('[db:uat:reset] PLAN');
  console.log(`  target database: ${UAT_DATABASE} (ONLY)`);
  console.log(`  live database from database.json: ${conn.database} (NOT touched)`);
  console.log(`  source dump: ${options.source}`);
  console.log(`  container binary: ${conn.container}/pg_restore`);
  console.log('  1. terminate other sessions connected to sa4e_db_uat');
  console.log('  2. DROP SCHEMA public CASCADE');
  console.log('  3. DROP EXTENSION IF EXISTS vector; CREATE EXTENSION vector');
  console.log('  4. pg_restore -d sa4e_db_uat --jobs=4 --no-owner --clean --if-exists');
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const conn = readUatConnection();
  assertSeparateSourceDatabase(conn);
  if (!fs.existsSync(options.source)) {
    throw new Error(`Source dump not found: ${options.source}`);
  }
  printPlan(conn, options);
  if (options.dryRun) {
    console.log('[db:uat:reset] DRY RUN — no database changes performed');
    return;
  }

  const filename = path.basename(options.source);
  const containerPath = containerPathFor(`uat-reset-${filename}`);
  execDocker(['cp', options.source, `${conn.container}:${containerPath}`]);
  try {
    execPsql(
      conn,
      UAT_DATABASE,
      `select pg_terminate_backend(pid) from pg_stat_activity
       where datname = '${UAT_DATABASE}' and pid <> pg_backend_pid();`,
    );
    execPsql(conn, UAT_DATABASE, 'drop schema public cascade;');
    execPsql(conn, UAT_DATABASE, 'drop extension if exists vector; create extension vector;');
    console.log(`[db:uat:reset] Restoring into ${UAT_DATABASE} ...`);
    execPgRestore(conn, UAT_DATABASE, containerPath);
    console.log('[db:uat:reset] OK — restore completed');
  } finally {
    removeContainerFile(conn.container, containerPath);
  }
}

try {
  main();
} catch (error) {
  console.error(`[db:uat:reset] FAILED — ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
