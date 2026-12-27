/**
 * SA4E-413/414 — the git command runner of the snapshot bootstrap.
 *
 * Root fix (SA4E-459 C2): the old runner answered `null` for EVERY failure,
 * and `null` means "not a git repository" ⇒ a `git rev-parse HEAD` that merely
 * TIMED OUT on a busy host minted the snapshot on a synthetic `workspace:`
 * commit (a new lineage for an unchanged HEAD). Now:
 *   - git ran and exited non-zero (not a repo, no remote, detached…) ⇒ `null`;
 *   - git is not installed (ENOENT) ⇒ `null` (the workspace cannot be read as git);
 *   - a TRANSIENT failure (timeout / killed) ⇒ one retry, then GitUnavailableError.
 */
import { execFileSync } from 'node:child_process';

/** Hang guard of one git call — git plumbing answers in milliseconds when healthy. */
const GIT_TIMEOUT_MS = 3000;
/** One retry absorbs a spawn delay on a loaded host; a real hang still fails. */
const TRANSIENT_ATTEMPTS = 2;

/** Git could not answer (timeout / killed) — the revision is UNKNOWN, never guessed. */
export class GitUnavailableError extends Error {
  readonly code = 'GIT_UNAVAILABLE';
  constructor(args: readonly string[], cause: unknown) {
    super(`git ${args.join(' ')} did not answer (${describe(cause)}) — the snapshot revision cannot be resolved`);
    this.name = 'GitUnavailableError';
  }
}

/** The exec seam (execFileSync in production, a plain function in tests). */
export type GitExec = (file: string, args: string[], options: Record<string, unknown>) => string;
/** The fields of a child_process failure that tell its kind apart. */
interface ExecFailure { code?: string; signal?: string | null; status?: number | null }

/**
 * Run one git command (shell:false).
 * @param workspace - the working directory
 * @param args - the git arguments
 * @param exec - the process runner (injectable for tests)
 * @returns trimmed stdout, or null when git answered with a non-zero exit / is not installed
 * @throws GitUnavailableError when git timed out or was killed twice in a row
 */
export function runGit(workspace: string, args: string[], exec: GitExec = execFileSync as GitExec): string | null {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < TRANSIENT_ATTEMPTS; attempt++) {
    try {
      return exec('git', args, {
        cwd: workspace, encoding: 'utf8', timeout: GIT_TIMEOUT_MS, windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      }).toString().trim();
    } catch (err) {
      if (!isTransient(err as ExecFailure)) return null;
      lastError = err;
    }
  }
  throw new GitUnavailableError(args, lastError);
}

/** A timeout or a kill is transient; an exit status or a missing binary is an answer. */
function isTransient(err: ExecFailure): boolean {
  if (err.code === 'ENOENT') return false;
  return err.code === 'ETIMEDOUT' || Boolean(err.signal);
}

/** A short, secret-free description of the failure. */
function describe(cause: unknown): string {
  const err = (cause ?? {}) as ExecFailure;
  return err.code ?? (err.signal ? `signal ${err.signal}` : 'unknown');
}
