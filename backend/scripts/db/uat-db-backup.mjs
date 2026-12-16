#!/usr/bin/env node
/**
 * Back up ONLY sa4e_db_uat from the production PostgreSQL instance.
 *
 * The pg_dump binary runs inside sa4e-postgres, then the custom-format archive
 * is copied to backend/backups/. A gzip-compressed custom archive is requested
 * by policy; pg_dump custom format uses gzip internally, so the archive stays
 * directly readable by pg_restore.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  BACKEND_ROOT,
  UAT_DATABASE,
  containerPathFor,
  execDocker,
  execPgDump,
  execPgRestoreList,
  readUatConnection,
  removeContainerFile,
  timestamp,
} from './uat-db-lib.mjs';

function main() {
  const conn = readUatConnection();
  const stamp = timestamp();
  const filename = `sa4e_db_uat_${stamp}.dump`;
  const containerPath = containerPathFor(filename);
  const outDir = path.join(BACKEND_ROOT, 'backups');
  const outFile = path.join(outDir, filename);

  fs.mkdirSync(outDir, { recursive: true });
  console.log(`[db:uat:backup] Dumping ${UAT_DATABASE} via ${conn.container}/pg_dump ...`);
  execPgDump(conn, UAT_DATABASE, containerPath);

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
