#!/usr/bin/env node
/**
 * Inspect the dedicated UAT database on the production PostgreSQL instance.
 *
 * Connection parameters come from backend/.code-intel/database.json. Only the
 * UAT database name is fixed by policy; host, port, user and password are not
 * duplicated in this script.
 */
import {
  UAT_DATABASE,
  execPsql,
  readUatConnection,
} from './uat-db-lib.mjs';

function parseVectorVersion(version) {
  const match = /^(\d+)\.(\d+)/.exec(version ?? '');
  if (!match) return null;
  return { major: Number(match[1]), minor: Number(match[2]) };
}

function main() {
  const conn = readUatConnection();
  const serverVersion = execPsql(conn, UAT_DATABASE, 'select version();');
  const vectorVersion = execPsql(
    conn,
    UAT_DATABASE,
    "select coalesce((select extversion from pg_extension where extname = 'vector'), '');",
  );

  console.log(`UAT database: ${UAT_DATABASE}`);
  console.log(`Connection source: backend/.code-intel/database.json (active engine)`);
  console.log(`Host/port: ${conn.host}:${conn.port}`);
  console.log(`Server: ${serverVersion}`);
  console.log(`vector extension: ${vectorVersion || 'MISSING'}`);

  const parsed = parseVectorVersion(vectorVersion);
  if (!parsed) {
    console.error('[db:uat:info] FAIL — pgvector extension "vector" is missing');
    process.exitCode = 1;
    return;
  }
  if (parsed.major < 0 || (parsed.major === 0 && parsed.minor < 5)) {
    console.error(`[db:uat:info] FAIL — vector ${vectorVersion} is below the required 0.5 minimum`);
    process.exitCode = 1;
    return;
  }
  console.log('[db:uat:info] OK — UAT database and pgvector preconditions satisfied');
}

try {
  main();
} catch (error) {
  console.error(`[db:uat:info] FAILED — ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
