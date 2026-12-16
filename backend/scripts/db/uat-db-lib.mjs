import fs from 'node:fs';
import path from 'node:path';
import { createDecipheriv } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const BACKEND_ROOT = path.resolve(HERE, '..', '..');
export const UAT_DATABASE = 'sa4e_db_uat';
export const PROD_CONTAINER = 'sa4e-postgres';
export const DEFAULT_SOURCE_DUMP = 'sa4e_db_2026-12-16-10-40-49.dump';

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

export function assertSeparateSourceDatabase(conn) {
  if (conn.database === UAT_DATABASE) {
    throw new Error(`Source database must differ from ${UAT_DATABASE}; refusing ambiguous operation`);
  }
}

export function quoteIdent(value) {
  return '"' + String(value).replaceAll('"', '""') + '"';
}

function runDocker(args, input) {
  const result = spawnSync('docker', args, {
    cwd: BACKEND_ROOT,
    encoding: 'utf8',
    input,
    windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const detail = String(result.stderr || result.stdout || '').trim();
    throw new Error(`docker ${args[0]} failed (exit ${result.status})${detail ? ': ' + detail : ''}`);
  }
  return String(result.stdout || '');
}

export function execDocker(args) {
  return runDocker(args, undefined);
}

function escapePgPass(value) {
  return String(value).replaceAll('\\', '\\\\').replaceAll(':', '\\:');
}

export function execWithPassword(conn, commandArgs) {
  const pgpassPath = `/tmp/.sa4e-pgpass-${process.pid}-${Date.now()}`;
  const pgpass = `*:*:*:*:${escapePgPass(conn.username)}:${escapePgPass(conn.password)}\n`;
  const shell = 'p=$1; shift; trap \'rm -f "$p"\' EXIT; umask 077; cat > "$p"; PGPASSFILE="$p" "$@"';
  const args = ['exec', '-i', conn.container, 'sh', '-c', shell, 'sh', pgpassPath, ...commandArgs];
  return runDocker(args, pgpass);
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

export function execPgRestore(conn, database, containerPath) {
  const args = [
    'pg_restore', '-d', database, '-h', conn.host, '-p', String(conn.port), '-U', conn.username,
    '--jobs=4', '--no-owner', '--clean', '--if-exists', containerPath,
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

export function parseFlags(argv, allowed) {
  const flags = {};
  for (const arg of argv) {
    if (!allowed.includes(arg)) throw new Error(`Unknown argument: ${arg}`);
    flags[arg.replace(/^--/, '')] = true;
  }
  return flags;
}
