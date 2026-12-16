import fs from 'node:fs';
import path from 'node:path';
import { createDecipheriv } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const BACKEND_ROOT = path.resolve(HERE, '..', '..');
export const REPO_ROOT = path.resolve(BACKEND_ROOT, '..');
export const EVIDENCE_DIR = path.join(REPO_ROOT, 'documents', 'KB-RAG-PIPELINE', 'evidence', 'uat-db');

export const UAT_DATABASE = 'sa4e_db_uat';
export const UAT_SCRATCH_DATABASE = 'sa4e_db_uat_scratch';
export const MANAGED_DATABASES = [UAT_DATABASE, UAT_SCRATCH_DATABASE];
export const PROD_CONTAINER = 'sa4e-postgres';
export const DEFAULT_SOURCE_DUMP = 'sa4e_db_2026-12-16-10-40-49.dump';
const TRUTHY = new Set(['1', 'true', 'yes', 'on']);

function decryptStoredPassword(raw, keyPath) {
  if (!raw?.startsWith('ENC:')) return raw ?? '';
  const key = fs.readFileSync(keyPath);
  const payload = Buffer.from(raw.slice(4), 'base64');
  const iv = payload.subarray(0, 12);
  const tag = payload.subarray(payload.length - 16);
  const ciphertext = payload.subarray(12, payload.length - 16);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

export function readUatConnection() {
  const dataDir = path.join(BACKEND_ROOT, '.code-intel');
  const configPath = path.join(dataDir, 'database.json');
  const raw = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const engineName = raw.activeEngine;
  const engine = raw.engines?.[engineName];
  if (engineName !== 'postgresql' || !engine) {
    throw new Error(`Active engine in database.json must be postgresql (got ${engineName})`);
  }
  const required = ['host', 'port', 'username', 'password', 'database'];
  for (const key of required) {
    if (engine[key] === undefined || engine[key] === '') {
      throw new Error(`database.json engines.postgresql.${key} is required`);
    }
  }
  const password = decryptStoredPassword(engine.password, path.join(dataDir, '.dbkey'));
  return {
    host: String(engine.host),
    port: Number(engine.port),
    username: String(engine.username),
    password,
    database: String(engine.database),
    container: PROD_CONTAINER,
  };
}

export function quoteIdent(value) {
  return '"' + String(value).replaceAll('"', '""') + '"';
}

/** The live database from database.json must never be a reset/down target. */
export function assertNotLiveDatabase(conn, target) {
  if (target === conn.database) {
    throw new Error(`Refusing to operate on the live database "${target}" from database.json`);
  }
  return target;
}

export function stagingDatabase(target) {
  return `${target}_restore`;
}

export function retiredDatabase(target) {
  return `${target}_old`;
}

/** Only databases explicitly managed by these scripts may be dropped. */
export function assertManagedName(name) {
  const allowed = new Set();
  for (const db of MANAGED_DATABASES) {
    allowed.add(db);
    allowed.add(stagingDatabase(db));
    allowed.add(retiredDatabase(db));
  }
  if (!allowed.has(name)) {
    throw new Error(`Refusing to operate on database "${name}" — allowed: ${[...allowed].join(', ')}`);
  }
  return name;
}

/**
 * Target database resolution.
 * Channel 1 (primary, npm-safe): env DB_UAT_TARGET.
 * Channel 2 (secondary): --target <db> CLI flag (works with `node script.mjs`).
 */
export function resolveTarget(argv = process.argv.slice(2), env = process.env) {
  const argIndex = argv.indexOf('--target');
  const fromArg = argIndex >= 0 ? argv[argIndex + 1] : undefined;
  const target = String(fromArg || env.DB_UAT_TARGET || UAT_DATABASE).trim();
  if (!MANAGED_DATABASES.includes(target)) {
    throw new Error(`Refusing target database "${target}" — allowed targets: ${MANAGED_DATABASES.join(', ')}`);
  }
  return target;
}

/**
 * Source dump resolution.
 * Channel 1 (primary, npm-safe): env DB_UAT_SOURCE.
 * Channel 2 (secondary): --source <path> CLI flag.
 */
export function resolveSource(argv = process.argv.slice(2), env = process.env) {
  const argIndex = argv.indexOf('--source');
  const fromArg = argIndex >= 0 ? argv[argIndex + 1] : undefined;
  const raw = String(fromArg || env.DB_UAT_SOURCE || DEFAULT_SOURCE_DUMP).trim();
  if (raw === DEFAULT_SOURCE_DUMP) return path.join(BACKEND_ROOT, 'backups', raw);
  return path.isAbsolute(raw) ? raw : path.resolve(BACKEND_ROOT, raw);
}

/**
 * Apply-mode resolution — SAFE BY DEFAULT.
 *
 * npm >= 11 swallows `--flag` passed after a single `--` (it parses them as npm
 * configs and the script receives an EMPTY argv). The only reliable channels
 * are therefore:
 *   1. env var  DB_UAT_APPLY=1        (primary, npm-safe)
 *   2. argv     --apply                (direct `node script.mjs --apply`, or
 *                                      `npm run <script> -- -- --apply`)
 * An npm config flag (npm_config_apply / npm_config_dry_run) is NEVER treated
 * as authorisation: it may come from a global .npmrc, so it can only produce a
 * warning, never an action.
 */
export function resolveApply(argv = process.argv.slice(2), env = process.env) {
  const hasApplyFlag = argv.includes('--apply');
  const hasDryFlag = argv.includes('--dry-run');
  const envApply = TRUTHY.has(String(env.DB_UAT_APPLY ?? '').toLowerCase());
  if (hasDryFlag && (hasApplyFlag || envApply)) {
    throw new Error('Conflicting request: --dry-run cannot be combined with --apply or DB_UAT_APPLY.');
  }
  return {
    apply: hasApplyFlag || envApply,
    dryRun: hasDryFlag,
    npmSwallowedApply: env.npm_config_apply === 'true',
    npmSwallowedDry: env.npm_config_dry_run === 'true',
    npmSwallowedYes: env.npm_config_yes === 'true',
  };
}

/** Down-mode resolution — same safe-by-default contract as reset. */
export function resolveYes(argv = process.argv.slice(2), env = process.env) {
  const hasYesFlag = argv.includes('--yes');
  const envYes = TRUTHY.has(String(env.DB_UAT_DOWN ?? '').toLowerCase());
  if (hasYesFlag && envYes) {
    throw new Error('Conflicting request: --yes and DB_UAT_DOWN were both provided.');
  }
  return {
    confirmed: hasYesFlag || envYes,
    npmSwallowedYes: env.npm_config_yes === 'true',
  };
}

export function printInvocation(name, env = process.env) {
  const argv = process.argv.slice(2);
  console.log(
    `[${name}] argv: ${JSON.stringify(argv)} · env: DB_UAT_APPLY=${env.DB_UAT_APPLY ?? ''} ` +
    `DB_UAT_DOWN=${env.DB_UAT_DOWN ?? ''} DB_UAT_SOURCE=${env.DB_UAT_SOURCE ?? ''} ` +
    `DB_UAT_TARGET=${env.DB_UAT_TARGET ?? ''}`,
  );
}

export function printNpmFlagWarning(name, mode) {
  if (mode.npmSwallowedApply) {
    console.warn(`[${name}] WARNING — npm swallowed --apply (npm 11 parses it as an npm config; the script never received it).`);
    console.warn(`[${name}] WARNING — staying in PLAN mode. Use one of:`);
    console.warn(`[${name}] WARNING —   npm run ${name}:apply`);
    console.warn(`[${name}] WARNING —   DB_UAT_APPLY=1 npm run ${name}`);
    console.warn(`[${name}] WARNING —   npm run ${name} -- -- --apply`);
  }
  if (mode.npmSwallowedDry) {
    console.log(`[${name}] npm reported --dry-run via npm_config_dry_run — staying in PLAN mode (no writes).`);
  }
  if (mode.npmSwallowedYes) {
    console.warn(`[${name}] WARNING — npm swallowed --yes (npm 11 parses it as an npm config; the script never received it).`);
    console.warn(`[${name}] WARNING — staying in REFUSED mode. Use one of:`);
    console.warn(`[${name}] WARNING —   npm run ${name}:apply`);
    console.warn(`[${name}] WARNING —   DB_UAT_DOWN=1 npm run ${name}`);
    console.warn(`[${name}] WARNING —   npm run ${name} -- -- --yes`);
  }
}

export function runDockerCapture(args, input) {
  const result = spawnSync('docker', args, {
    cwd: BACKEND_ROOT,
    encoding: 'utf8',
    input,
    maxBuffer: 128 * 1024 * 1024,
    windowsHide: true,
  });
  if (result.error) throw result.error;
  return {
    status: result.status ?? -1,
    stdout: String(result.stdout || ''),
    stderr: String(result.stderr || ''),
  };
}

export function runDocker(args, input) {
  const result = runDockerCapture(args, input);
  if (result.status !== 0) {
    const detail = result.stderr.trim() || result.stdout.trim();
    throw new Error(`docker ${args[0]} failed (exit ${result.status})${detail ? ': ' + detail : ''}`);
  }
  return result.stdout;
}

export function execDocker(args) {
  return runDocker(args, undefined);
}

function escapePgPass(value) {
  return String(value).replaceAll('\\', '\\\\').replaceAll(':', '\\:');
}

function pgpassShell(conn) {
  const pgpassPath = `/tmp/.sa4e-pgpass-${process.pid}-${Date.now()}`;
  const pgpass = `*:*:*:*:${escapePgPass(conn.username)}:${escapePgPass(conn.password)}\n`;
  const shell = 'p=$1; shift; trap \'rm -f "$p"\' EXIT; umask 077; cat > "$p"; PGPASSFILE="$p" "$@"';
  const args = ['exec', '-i', conn.container, 'sh', '-c', shell, 'sh', pgpassPath];
  return { args, pgpass };
}

export function execWithPasswordCapture(conn, commandArgs) {
  const { args, pgpass } = pgpassShell(conn);
  return runDockerCapture([...args, ...commandArgs], pgpass);
}

export function execWithPassword(conn, commandArgs) {
  const result = execWithPasswordCapture(conn, commandArgs);
  if (result.status !== 0) {
    const detail = result.stderr.trim() || result.stdout.trim();
    throw new Error(`command failed (exit ${result.status}): ${commandArgs[0]}${detail ? ': ' + detail : ''}`);
  }
  return result.stdout;
}

export function execPsql(conn, database, sql) {
  const args = [
    'psql', '-X', '-v', 'ON_ERROR_STOP=1',
    '-h', conn.host, '-p', String(conn.port), '-U', conn.username, '-d', database, '-Atc', sql,
  ];
  return execWithPassword(conn, args).trim();
}

export function execPgRestoreList(conn, archivePath) {
  return execWithPassword(conn, ['pg_restore', '--list', archivePath]);
}

export function execPgDump(conn, database, containerPath) {
  const args = [
    'pg_dump', '-h', conn.host, '-p', String(conn.port), '-U', conn.username,
    '-d', database, '-F', 'c', '-Z', '6', '-f', containerPath,
  ];
  return execWithPassword(conn, args);
}

export function containerPathFor(filename) {
  return `/tmp/${filename}`;
}

export function removeContainerFile(container, filePath) {
  execDocker(['exec', container, 'rm', '-f', filePath]);
}

export function timestamp() {
  const d = new Date();
  const p = (value) => String(value).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

/** Parse the `pg_restore --list` header for TOC count and source server version. */
export function parseArchiveHeader(list) {
  const tocMatch = /;\s*TOC Entries:\s*(\d+)/.exec(list);
  const versionMatch = /Dumped from database version:\s*(.+)/.exec(list);
  return {
    tocEntries: tocMatch ? Number(tocMatch[1]) : 0,
    sourceVersion: versionMatch ? versionMatch[1].trim() : '',
  };
}

export function majorVersion(versionString) {
  const match = /(\d+)/.exec(String(versionString ?? ''));
  return match ? Number(match[1]) : null;
}

export function databaseExists(conn, database) {
  const count = execPsql(
    conn, 'postgres',
    `select count(*) from pg_database where datname = '${database.replaceAll("'", "''")}';`,
  );
  return count === '1';
}

export function terminateConnections(conn, database) {
  execPsql(
    conn, 'postgres',
    'select pg_terminate_backend(pid) from pg_stat_activity ' +
    `where datname = '${database.replaceAll("'", "''")}' and pid <> pg_backend_pid();`,
  );
}

export function dropDatabaseIfExists(conn, database) {
  assertManagedName(database);
  terminateConnections(conn, database);
  execPsql(conn, 'postgres', `drop database if exists ${quoteIdent(database)};`);
}

export function createDatabaseIfMissing(conn, database) {
  assertManagedName(database);
  if (!databaseExists(conn, database)) {
    execPsql(conn, 'postgres', `create database ${quoteIdent(database)} template template0;`);
  }
  return database;
}

function relationExists(conn, database, table) {
  const count = execPsql(
    conn, database,
    'select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace ' +
    `where n.nspname = 'public' and c.relname = '${table.replaceAll("'", "''")}' ` +
    "and c.relkind in ('r', 'p', 'v', 'm');",
  );
  return count === '1';
}

function columnExists(conn, database, table, column) {
  const count = execPsql(
    conn, database,
    'select count(*) from information_schema.columns ' +
    `where table_schema = 'public' and table_name = '${table.replaceAll("'", "''")}' ` +
    `and column_name = '${column.replaceAll("'", "''")}';`,
  );
  return count === '1';
}

function countRows(conn, database, table) {
  if (!relationExists(conn, database, table)) return null;
  return Number(execPsql(conn, database, `select count(*) from public.${table};`));
}

/** Structural + data verification used before and after the atomic swap. */
export function verifyDatabase(conn, database) {
  const publicSchema = execPsql(
    conn, database,
    "select count(*) from information_schema.schemata where schema_name = 'public';",
  ) === '1';
  const vectorVersion = execPsql(
    conn, database,
    "select coalesce((select extversion from pg_extension where extname = 'vector'), '');",
  );
  const tableCount = Number(execPsql(
    conn, database,
    "select count(*) from information_schema.tables where table_schema = 'public';",
  ));
  const counts = {};
  for (const table of ['knowledge_entries', 'knowledge_vectors', 'pending_tasks', 'code_embedding', 'code_chunk']) {
    counts[table] = countRows(conn, database, table);
  }
  counts.knowledge_entries_with_vector = (
    relationExists(conn, database, 'knowledge_entries')
    && columnExists(conn, database, 'knowledge_entries', 'vector')
  )
    ? Number(execPsql(conn, database, 'select count(*) from public.knowledge_entries where vector is not null;'))
    : null;
  return { database, publicSchema, vectorVersion, tableCount, counts };
}

export function formatVerification(label, result) {
  const lines = [
    `[${label}] ${result.database}`,
    `  public schema: ${result.publicSchema ? 'present' : 'MISSING'}`,
    `  vector extension: ${result.vectorVersion || 'MISSING'}`,
    `  public tables: ${result.tableCount}`,
  ];
  for (const [table, count] of Object.entries(result.counts)) {
    lines.push(`  ${table}: ${count === null ? 'MISSING' : count}`);
  }
  return lines.join('\n');
}

export function verificationPassed(result) {
  return result.publicSchema && result.tableCount > 0 && result.vectorVersion !== '';
}

export function writeEvidenceFile(filename, content) {
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  const target = path.join(EVIDENCE_DIR, filename);
  fs.writeFileSync(target, content, 'utf8');
  return target;
}
