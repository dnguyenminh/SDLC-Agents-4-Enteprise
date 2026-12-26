/**
 * SA4E-479 — BackupCapability: can this server trigger a pg_dump itself? (TDD D8, 8)
 * `execFile('pg_dump', ['--version'])` with a 5 s timeout, major compared with the server's.
 * Cached 60 s. SQLite: the trigger is PostgreSQL-only, the operator records a copied file.
 */
import { execFile } from 'node:child_process';

/** Probe timeout (TDD 8). */
export const PROBE_TIMEOUT_MS = 5000;
/** Cache lifetime of a probe result (TDD 8). */
export const PROBE_CACHE_MS = 60_000;

/** Result of one probe. */
export interface BackupCapabilityResult {
  readonly canTrigger: boolean;
  readonly reason: string | null;
  readonly pgDumpMajor: number | null;
  readonly serverMajor: number | null;
}

/** `execFile` port (injectable for tests). */
export type ExecFileFn = (file: string, args: readonly string[], opts: { timeout: number }) => Promise<{ stdout: string }>;

/** Default port over node:child_process.execFile (no shell). */
export const nodeExecFile: ExecFileFn = (file, args, opts) => new Promise((resolve, reject) => {
  execFile(file, [...args], { timeout: opts.timeout, windowsHide: true }, (err, stdout) => (err ? reject(err) : resolve({ stdout: String(stdout) })));
});

/** Major version from `pg_dump (PostgreSQL) 16.2` / `16.2 (Debian ...)`. */
export function parseMajor(text: string): number | null {
  const m = /(\d+)(?:\.\d+)?/.exec(text.replace(/^[^\d]*/, ''));
  return m ? Number(m[1]) : null;
}

/** Cached probe of the local pg_dump against the server version. */
export class BackupCapability {
  private cached: { at: number; result: BackupCapabilityResult } | null = null;

  constructor(private readonly exec: ExecFileFn = nodeExecFile, private readonly now: () => number = Date.now) {}

  /** Probe (or return the cached result). @param serverVersion `SHOW server_version` of the target, null on SQLite */
  async probe(serverVersion: string | null): Promise<BackupCapabilityResult> {
    if (this.cached && this.now() - this.cached.at < PROBE_CACHE_MS) return this.cached.result;
    const result = await this.measure(serverVersion);
    this.cached = { at: this.now(), result };
    return result;
  }

  /** One uncached measurement. */
  private async measure(serverVersion: string | null): Promise<BackupCapabilityResult> {
    if (serverVersion === null) return { canTrigger: false, reason: 'automatic backup is PostgreSQL-only: copy the SQLite file into the backup directory and record it', pgDumpMajor: null, serverMajor: null };
    const serverMajor = parseMajor(serverVersion);
    let pgDumpMajor: number | null;
    try {
      pgDumpMajor = parseMajor((await this.exec('pg_dump', ['--version'], { timeout: PROBE_TIMEOUT_MS })).stdout);
    } catch (err) {
      return { canTrigger: false, reason: `pg_dump is not usable on this server: ${(err as Error).message}`, pgDumpMajor: null, serverMajor };
    }
    if (pgDumpMajor === null || serverMajor === null) return { canTrigger: false, reason: 'cannot read the pg_dump or server version', pgDumpMajor, serverMajor };
    if (pgDumpMajor < serverMajor) return { canTrigger: false, reason: `pg_dump ${pgDumpMajor} is older than server ${serverMajor}`, pgDumpMajor, serverMajor };
    return { canTrigger: true, reason: null, pgDumpMajor, serverMajor };
  }
}
