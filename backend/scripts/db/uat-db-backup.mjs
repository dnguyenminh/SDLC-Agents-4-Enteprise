#!/usr/bin/env node
/**
 * Back up ONLY a managed UAT database (sa4e_db_uat, or sa4e_db_uat_scratch for
 * tests) from the production PostgreSQL instance.
 *
 * The pg_dump binary runs inside sa4e-postgres, then the custom-format archive
 * is copied to backend/backups/. A gzip-compressed custom archive is requested
 * by policy; pg_dump custom format uses gzip internally, so the archive stays
 * directly readable by pg_restore.
 *
 * Argument channels (npm >= 11 swallows `--flag` after a single `--`):
 *   - env (primary, npm-safe): DB_UAT_TARGET=<db>
 *   - argv (secondary):         node scripts/db/uat-db-backup.mjs --target <db>
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  BACKEND_ROOT,
  assertManagedName,
  assertNotLiveDatabase,
  containerPathFor,
  execDocker,
  execPgDump,
  execPgRestoreList,
  printInvocation,
  readUatConnection,
  removeContainerFile,
  resolveTarget,
  timestamp,
} from './uat-db-lib.mjs';

function main() {
  const argv = process.argv.slice(2);
  printInvocation('db:uat:backup');

  const conn = readUatConnection();
  const target = resolveTarget(argv);
  assertManagedName(target);
  assertNotLiveDatabase(conn, target);

  const stamp = timestamp();
  const filename = `${target}_${stamp}.dump`;
  const containerPath = containerPathFor(filename);
  const outDir = path.join(BACKEND_ROOT, 'backups');
  const outFile = path.join(outDir, filename);

  fs.mkdirSync(outDir, { recursive: true });
  console.log(`[db:uat:backup] Dumping ${target} via ${conn.container}/pg_dump ...`);
  execPgDump(conn, target, containerPath);

  try {
    execDocker(['cp', `${conn.container}:${containerPath}`, outFile]);
    const list = execPgRestoreList(conn, containerPath);
    const headerMatch = /;\s*TOC Entries:\s*(\d+)/.exec(list);
    const listedEntries = list.split(/\r?\n/).filter((line) => /^\d+;/.test(line)).length;
    const tocEntries = headerMatch ? Number(headerMatch[1]) : listedEntries;
    const size = fs.statSync(outFile).size;
    if (size === 0) throw new Error('pg_dump produced an empty archive');
    console.log(`[db:uat:backup] Archive: ${outFile}`);
    console.log(`[db:uat:backup] Bytes: ${size}`);
    console.log(`[db:uat:backup] pg_restore --list TOC entries: ${tocEntries}`);
    console.log('[db:uat:backup] OK');
  } finally {
    removeContainerFile(conn.container, containerPath);
  }
}

try {
  main();
} catch (error) {
  console.error(`[db:uat:backup] FAILED — ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
