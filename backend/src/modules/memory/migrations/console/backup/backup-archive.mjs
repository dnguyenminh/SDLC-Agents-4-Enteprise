/**
 * SA4E-335 / SA4E-479 — the shared pg_dump archive helpers (extracted from
 * scripts/db/backup-postgres.mjs). Plain ESM JavaScript with NO relative imports on purpose:
 * `npm run db:backup` runs it under plain `node`, and the admin Migrations console imports it
 * from TypeScript (allowJs), so `db:backup` and the console share one implementation.
 */
import fs from 'node:fs';
import path from 'node:path';
// Explicit import: this file is linted under `src/` (eslint no-undef) AND run by plain
// `node` via `npm run db:backup` — importing keeps both paths working without globals.
import { Buffer } from 'node:buffer';

/** Magic bytes of a pg_dump custom-format (-Fc) archive. */
export const PGDMP_MAGIC = 'PGDMP';
/** File-name pattern of a Postgres dump (`<db>_<stamp>.dump`). */
export const DUMP_RE = /^sa4e_db_[\d-]+/;
/** File-name pattern of a SQLite copy. */
export const SQLITE_RE = /^index\.db_[\d-]+/;
/** Default number of backup batches kept by the retention. */
export const DEFAULT_KEEP = 7;

/**
 * The default backup directory (`backend/backups`), shared by db:backup and the console.
 * @param {string} backendRoot absolute path of the backend package
 * @returns {string}
 */
export function defaultBackupDir(backendRoot) {
  return path.join(backendRoot, 'backups');
}

/**
 * Local-time stamp (YYYY-MM-DD-HH-mm-ss) so dump names match the operator's clock.
 * @param {Date} [d]
 * @returns {string}
 */
export function backupTimestamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

/**
 * The dump file name of a database at a stamp.
 * @param {string} database @param {string} stamp
 * @returns {string}
 */
export function dumpFileName(database, stamp) {
  return `${database}_${stamp}.dump`;
}

/**
 * True when the file starts with the PGDMP magic.
 * @param {string} file
 * @returns {boolean}
 */
export function hasPgDumpMagic(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const magic = Buffer.alloc(PGDMP_MAGIC.length);
    fs.readSync(fd, magic, 0, magic.length, 0);
    return magic.toString('latin1') === PGDMP_MAGIC;
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Validate a pg_dump archive: non-empty and PGDMP magic.
 * @param {string} file
 * @returns {number} the archive size in bytes
 * @throws {Error} when the archive is empty or not a custom-format archive
 */
export function assertPgDumpArchive(file) {
  const size = fs.statSync(file).size;
  if (size === 0) throw new Error('pg_dump produced an empty archive');
  if (!hasPgDumpMagic(file)) {
    throw new Error('pg_dump output is not a valid custom-format archive (missing PGDMP magic)');
  }
  return size;
}

/**
 * Delete all but the newest `keep` matches of `re` inside `dir`.
 * @param {string} dir @param {RegExp} re @param {number} keep
 * @returns {number} number of removed files
 */
export function pruneBackups(dir, re, keep) {
  const victims = fs.readdirSync(dir)
    .filter((f) => re.test(f))
    .map((f) => ({ f, m: fs.statSync(path.join(dir, f)).mtimeMs }))
    .sort((a, b) => b.m - a.m)
    .slice(keep);
  for (const { f } of victims) fs.rmSync(path.join(dir, f), { force: true });
  return victims.length;
}
