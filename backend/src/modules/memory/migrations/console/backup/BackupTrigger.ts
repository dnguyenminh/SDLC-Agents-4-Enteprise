/**
 * SA4E-479 — BackupTrigger: runs `pg_dump -Fc` with a FIXED argument array (no shell, no client
 * value) into the backup directory, PGPASSWORD only in the child env; then PGDMP magic + SHA-256.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { assertPgDumpArchive, backupTimestamp, dumpFileName } from './backup-archive.mjs';
import { sha256File } from './backup-file.js';

/** Server-side connection parameters (never from the client). */
export interface DumpConnection {
  readonly host: string;
  readonly port: number;
  readonly user: string;
  readonly password: string;
  readonly database: string;
}

/** What a trigger produced. */
export interface TriggeredBackup { readonly fileName: string; readonly sha256: string; readonly sizeBytes: number; readonly takenAt: string }

/** Runs pg_dump (injectable for tests). */
export type DumpRunner = (args: readonly string[], env: NodeJS.ProcessEnv) => Promise<void>;

/** Default runner over execFile; stderr becomes the error message. */
export const nodeDumpRunner: DumpRunner = (args, env) => new Promise((resolve, reject) => {
  execFile('pg_dump', [...args], { env, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (err, _out, stderr) => {
    if (err) reject(new Error(`pg_dump failed: ${String(stderr).trim() || err.message}`));
    else resolve();
  });
});

/** The fixed pg_dump argument array. */
export function dumpArgs(c: DumpConnection, file: string): string[] {
  return ['-Fc', '-h', c.host, '-p', String(c.port), '-U', c.user, '-d', c.database, '-f', file];
}

/** Trigger one dump (the child inherits PATH etc. from parentEnv; only PGPASSWORD is added). @throws Error when pg_dump fails or the archive is invalid */
export async function triggerBackup(c: DumpConnection, dir: string, run: DumpRunner = nodeDumpRunner, parentEnv: NodeJS.ProcessEnv = process.env): Promise<TriggeredBackup> {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const takenAt = new Date();
  const fileName = dumpFileName(c.database, backupTimestamp(takenAt));
  const file = path.join(dir, fileName);
  await run(dumpArgs(c, file), { ...parentEnv, PGPASSWORD: c.password });
  const sizeBytes = assertPgDumpArchive(file);
  return { fileName, sha256: await sha256File(file), sizeBytes, takenAt: takenAt.toISOString() };
}
