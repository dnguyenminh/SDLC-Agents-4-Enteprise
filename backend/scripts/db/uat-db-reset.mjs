#!/usr/bin/env node
/**
 * Reset a managed UAT database (sa4e_db_uat, or sa4e_db_uat_scratch for tests).
 *
 * SAFETY MODEL (2026-12-16 rewrite after the data-loss incident):
 *
 * 1. SAFE BY DEFAULT — without `--apply` (or DB_UAT_APPLY=1) this script only
 *    prints a PLAN and exits 0. It never writes anything.
 * 2. ATOMIC — the destructive work happens in a STAGING database
 *    (`<target>_restore`). The live target is only swapped in after the
 *    staging database has been restored AND verified. A failed restore leaves
 *    the live target completely untouched.
 * 3. NO "DROP SCHEMA THEN HOPE" — the previous implementation dropped
 *    `schema public` and then restored. Any restore failure left the database
 *    empty forever. That ordering is gone.
 * 4. PREFLIGHT — `pg_restore --list` is parsed before anything is written; the
 *    reset aborts when the archive has 0 TOC entries or was produced by an
 *    incompatible PostgreSQL major version.
 * 5. `--exit-on-error` on pg_restore so partial failures are detected.
 * 6. The live database from database.json (prod `sa4e_db`) is never a target.
 *
 * Argument channels (npm >= 11 swallows `--flag` after a single `--`):
 *   - env (primary, npm-safe): DB_UAT_APPLY=1, DB_UAT_SOURCE=<path>,
 *                               DB_UAT_TARGET=<db>
 *   - argv (secondary):         node scripts/db/uat-db-reset.mjs --apply
 *   - package.json aliases:     npm run db:uat:reset:apply
 * For npm >= 11 the compatible inline form is `npm run db:uat:reset -- -- --apply`.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  assertManagedName,
  assertNotLiveDatabase,
  containerPathFor,
  createDatabaseIfMissing,
  databaseExists,
  dropDatabaseIfExists,
  execDocker,
  execPgRestoreList,
  execPsql,
  execWithPasswordCapture,
  formatVerification,
  majorVersion,
  parseArchiveHeader,
  printInvocation,
  printNpmFlagWarning,
  quoteIdent,
  readUatConnection,
  resolveApply,
  resolveSource,
  resolveTarget,
  retiredDatabase,
  stagingDatabase,
  terminateConnections,
  timestamp,
  verificationPassed,
  verifyDatabase,
  writeEvidenceFile,
} from './uat-db-lib.mjs';

function printPlan(conn, target, source, mode) {
  const staging = stagingDatabase(target);
  const retired = retiredDatabase(target);
  console.log(
    mode.apply
      ? '[db:uat:reset] PLAN for APPLY (changes WILL be performed)'
      : '[db:uat:reset] PLAN (no database changes performed)',
  );
  console.log(`  mode: ${mode.apply ? 'APPLY' : 'PLAN/DRY-RUN'}`);
  console.log(`  target database: ${target} (ONLY)`);
  console.log(`  live database from database.json: ${conn.database} (NOT touched)`);
  console.log(`  source dump: ${source}`);
  console.log(`  container binary: ${conn.container}/pg_restore`);
  console.log(`  staging database: ${staging}`);
  console.log(`  retired database (dropped after swap): ${retired}`);
  console.log('  1. preflight: pg_restore --list (TOC entries + source PG version)');
  console.log(`  2. restore archive into STAGING db ${staging} (--jobs=4 --no-owner --no-privileges --exit-on-error)`);
  console.log('  3. verify staging: public schema + vector extension + table/row counts');
  console.log(`  4. swap: ${target} -> ${retired}, ${staging} -> ${target}, then drop ${retired}`);
  console.log('  5. verify the swapped-in target and print the final counts');
  console.log('  NOTE: the live target is only touched AFTER staging verification passes.');
}

function restoreIntoStaging(conn, staging, containerPath, logPath) {
  const args = [
    'pg_restore', '-d', staging,
    '-h', conn.host, '-p', String(conn.port), '-U', conn.username,
    '--jobs=4', '--no-owner', '--no-privileges', '--exit-on-error', '-v',
    containerPath,
  ];
  const result = execWithPasswordCapture(conn, args);
  const log = [
    `# command: pg_restore -d ${staging} --jobs=4 --no-owner --no-privileges --exit-on-error -v ${containerPath}`,
    `# started: ${new Date().toISOString()}`,
    `# exit code: ${result.status}`,
    '',
    '--- stdout ---',
    result.stdout,
    '--- stderr ---',
    result.stderr,
    '',
  ].join('\n');
  writeEvidenceFile(logPath, log);
  if (result.status !== 0) {
    const detail = result.stderr.trim() || result.stdout.trim();
    throw new Error(`pg_restore into staging "${staging}" failed (exit ${result.status}): ${detail}\nLog: ${logPath}`);
  }
  return logPath;
}

function swapIn(conn, target, staging) {
  const retired = retiredDatabase(target);
  const targetExists = databaseExists(conn, target);
  if (targetExists) {
    terminateConnections(conn, target);
    execPsql(conn, 'postgres', `alter database ${quoteIdent(target)} rename to ${quoteIdent(retired)};`);
    console.log(`[db:uat:reset] swapped out: ${target} -> ${retired}`);
  }
  execPsql(conn, 'postgres', `alter database ${quoteIdent(staging)} rename to ${quoteIdent(target)};`);
  console.log(`[db:uat:reset] swapped in: ${staging} -> ${target}`);
  if (targetExists) {
    dropDatabaseIfExists(conn, retired);
    console.log(`[db:uat:reset] dropped retired database: ${retired}`);
  }
}

function main() {
  const argv = process.argv.slice(2);
  const mode = resolveApply(argv);
  printInvocation('db:uat:reset');
  printNpmFlagWarning('db:uat:reset', mode);

  const conn = readUatConnection();
  const target = resolveTarget(argv);
  const source = resolveSource(argv);
  assertManagedName(target);
  assertNotLiveDatabase(conn, target);

  printPlan(conn, target, source, mode);

  if (!mode.apply) {
    console.log('[db:uat:reset] PLAN — no database changes performed');
    return;
  }

  if (!fs.existsSync(source)) {
    throw new Error(`Source dump not found: ${source}`);
  }

  // ---- Preflight: never write anything based on an unreadable/incompatible archive.
  const staging = stagingDatabase(target);
  const containerPath = containerPathFor(`uat-reset-${timestamp()}-${path.basename(source)}`);
  execDocker(['cp', source, `${conn.container}:${containerPath}`]);
  let stagingRestored = false;
  try {
    const header = parseArchiveHeader(execPgRestoreList(conn, containerPath));
    const serverMajor = majorVersion(
      execPsql(conn, 'postgres', 'show server_version;'),
    );
    const sourceMajor = majorVersion(header.sourceVersion);
    console.log(`[db:uat:reset] preflight: TOC entries=${header.tocEntries} sourceVersion="${header.sourceVersion}"`);
    if (header.tocEntries === 0) {
      throw new Error('Archive preflight failed: pg_restore --list reported 0 TOC entries — refusing to write.');
    }
    if (sourceMajor === null || serverMajor === null || sourceMajor !== serverMajor) {
      throw new Error(
        `Archive preflight failed: dump was produced by PostgreSQL "${header.sourceVersion}" ` +
        `but the server is PostgreSQL major ${serverMajor} — refusing to write.`,
      );
    }

    // ---- Restore into the STAGING database only.
    if (databaseExists(conn, staging)) {
      console.log(`[db:uat:reset] dropping stale staging database: ${staging}`);
      dropDatabaseIfExists(conn, staging);
    }
    createDatabaseIfMissing(conn, staging);
    const logPath = restoreIntoStaging(conn, staging, containerPath, `db-uat-reset-restore-${target}-${timestamp()}.log`);
    console.log(`[db:uat:reset] restore log: ${logPath}`);
    stagingRestored = true;

    // ---- Verify staging BEFORE touching the live target.
    const stagingReport = verifyDatabase(conn, staging);
    console.log(formatVerification('db:uat:reset] staging verify', stagingReport));
    if (!verificationPassed(stagingReport)) {
      throw new Error(
        `Staging verification failed for "${staging}" — the live target "${target}" was NOT touched. ` +
        `Restore log: ${logPath}`,
      );
    }

    // ---- Atomic swap.
    swapIn(conn, target, staging);

    // ---- Verify the swapped-in target.
    const finalReport = verifyDatabase(conn, target);
    console.log(formatVerification('db:uat:reset] final verify', finalReport));
    if (!verificationPassed(finalReport)) {
      throw new Error(`Post-swap verification failed for "${target}" — inspect the database immediately.`);
    }
    console.log(`[db:uat:reset] OK — ${target} restored and verified (atomic swap, no empty-window)`);
  } finally {
    if (!stagingRestored && databaseExists(conn, staging)) {
      try {
        dropDatabaseIfExists(conn, staging);
        console.log(`[db:uat:reset] cleaned up failed staging database: ${staging}`);
      } catch (cleanupError) {
        console.error(`[db:uat:reset] WARNING — could not clean up staging "${staging}": ${cleanupError.message}`);
      }
    }
    try {
      execDocker(['exec', conn.container, 'rm', '-f', containerPath]);
    } catch {
      /* best-effort cleanup of the temporary archive copy */
    }
  }
}

try {
  main();
} catch (error) {
  console.error(`[db:uat:reset] FAILED — ${error instanceof Error ? error.message : String(error)}`);
  console.error('[db:uat:reset] The live target database was not modified by this failure path.');
  process.exitCode = 1;
}
