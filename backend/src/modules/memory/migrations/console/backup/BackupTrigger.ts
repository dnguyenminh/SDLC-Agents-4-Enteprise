/**
 * SA4E-479 — BackupTrigger: runs `pg_dump -Fc` with a FIXED argument array (no shell, no client
 * value) into the backup directory, PGPASSWORD only in the child env; then PGDMP magic + SHA-256.
 */
import { spawn } from 'node:child_process';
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

/** Live progress events emitted while `pg_dump` runs. */
export type DumpProgressEvent =
  | { readonly type: 'line'; readonly line: string }
  | { readonly type: 'bytes'; readonly bytes: number };

/** Optional listener for live `pg_dump` output and written file size. */
export type DumpProgressHandler = (event: DumpProgressEvent) => void;

/** Runs pg_dump (injectable for tests). */
export type DumpRunner = (args: readonly string[], env: NodeJS.ProcessEnv, onProgress?: DumpProgressHandler) => Promise<void>;

const BYTES_POLL_MS = 1500;
const STDERR_TAIL_LIMIT = 4096;

/** Spawn `pg_dump`, streaming verbose stderr lines and polling archive size when `onProgress` is set. */
export const nodeDumpRunner: DumpRunner = (args, env, onProgress) => new Promise((resolve, reject) => {
  const file = args[args.length - 1];
  const spawnArgs = onProgress ? [...args, '-v'] : [...args];
  const child = spawn('pg_dump', spawnArgs, { env, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  let stderrTail = '';
  let lineBuf = '';
  const poll = onProgress && file ? setInterval(() => {
    try { onProgress({ type: 'bytes', bytes: fs.statSync(file).size }); } catch { /* file not created yet */ }
  }, BYTES_POLL_MS) : null;
  poll?.unref?.();

  const stop = () => { if (poll) clearInterval(poll); };
  child.stderr?.on('data', (chunk: Buffer) => {
    const text = chunk.toString('utf8');
    stderrTail = (stderrTail + text).slice(-STDERR_TAIL_LIMIT);
    if (!onProgress) return;
    lineBuf += text;
    const lines = lineBuf.split(/\r?\n/);
    lineBuf = lines.pop() ?? '';
    for (const raw of lines) {
      const line = raw.trim();
      if (line) onProgress({ type: 'line', line });
    }
  });
  child.on('error', (err) => {
    stop();
    reject(new Error(`pg_dump failed: ${err.message}`));
  });
  child.on('close', (code) => {
    stop();
    const tail = lineBuf.trim();
    if (onProgress && tail) onProgress({ type: 'line', line: tail });
    if (code === 0) resolve();
    else reject(new Error(`pg_dump failed: ${stderrTail.trim() || `exit code ${code ?? 'unknown'}`}`));
  });
});

/** The fixed pg_dump argument array. */
export function dumpArgs(c: DumpConnection, file: string): string[] {
  return ['-Fc', '-h', c.host, '-p', String(c.port), '-U', c.user, '-d', c.database, '-f', file];
}

/** Trigger one dump (the child inherits PATH etc. from parentEnv; only PGPASSWORD is added). @throws Error when pg_dump fails or the archive is invalid */
export async function triggerBackup(
  c: DumpConnection,
  dir: string,
  run: DumpRunner = nodeDumpRunner,
  parentEnv: NodeJS.ProcessEnv = process.env,
  onProgress?: DumpProgressHandler,
): Promise<TriggeredBackup> {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const takenAt = new Date();
  const fileName = dumpFileName(c.database, backupTimestamp(takenAt));
  const file = path.join(dir, fileName);
  await run(dumpArgs(c, file), { ...parentEnv, PGPASSWORD: c.password }, onProgress);
  const sizeBytes = assertPgDumpArchive(file);
  return { fileName, sha256: await sha256File(file), sizeBytes, takenAt: takenAt.toISOString() };
}
