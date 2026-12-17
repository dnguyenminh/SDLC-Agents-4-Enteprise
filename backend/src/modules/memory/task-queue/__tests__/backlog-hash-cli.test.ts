/**
 * SA4E-468 R7 — the CLI contract of the `kb:backlog:hash:*` commands.
 *
 * Traces (TDD §7.4.3 / §11.4.3):
 *   - the mode conflict is REFUSED with exit code 2 and
 *     `KB_BACKLOG_MODE_CONFLICT` — ZERO writes;
 *   - the project scope is REQUIRED (the mutation is project-scoped — D‑SEC‑02);
 *   - the APPLY without `KB_BACKLOG_ALLOW_WRITE=1` is REFUSED with exit code 2
 *     and `KB_BACKLOG_WRITE_NOT_ALLOWED` — ZERO writes;
 *   - the header is ALWAYS the FIRST stdout line.
 *
 * The REAL script is spawned (`node --import tsx`) — the contract is asserted
 * on the process exit code + the stderr line, not on a mock.
 */
import { describe, it, expect } from 'vitest';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const BACKEND_ROOT = path.resolve(__dirname, '../../../../..');
const SCRIPT = path.join(BACKEND_ROOT, 'scripts', 'kb-backlog', 'hash-backlog.mjs');

/** The outcome of one script run. */
interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

/** Spawn the REAL script — the exit code + the streams are the contract. */
async function run(args: string[], env: Record<string, string> = {}): Promise<RunResult> {
  try {
    const { stdout, stderr } = await exec(
      process.execPath, ['--import', 'tsx', SCRIPT, ...args],
      { cwd: BACKEND_ROOT, env: { ...process.env, ...env }, timeout: 120_000 },
    );
    return { code: 0, stdout, stderr };
  } catch (err) {
    const e = err as { code?: number; stdout?: string; stderr?: string };
    return { code: e.code ?? 1, stdout: e.stdout ?? '', stderr: e.stderr ?? '' };
  }
}

describe('the R7 CLI — the refusals (exit code 2, ZERO writes)', () => {
  it('REFUSES a mode conflict — it never silently picks one', async () => {
    const result = await run(['--apply'], { KB_BACKLOG_MODE: 'plan' });

    expect(result.code).toBe(2);
    expect(result.stderr).toContain('KB_BACKLOG_MODE_CONFLICT');
  });

  it('REFUSES a mode conflict carried by the env var', async () => {
    const result = await run(['--dry-run'], { KB_BACKLOG_MODE: 'apply' });

    expect(result.code).toBe(2);
    expect(result.stderr).toContain('KB_BACKLOG_MODE_CONFLICT');
  });

  it('REFUSES a PLAN without the project scope — the mutation is project-scoped', async () => {
    const result = await run(['--dry-run'], { KB_BACKLOG_PROJECT: '' });

    expect(result.code).toBe(2);
    expect(result.stderr).toContain('KB_BACKLOG_PROJECT_REQUIRED');
  });

  it('REFUSES an APPLY without KB_BACKLOG_ALLOW_WRITE=1 — it never reaches the DB', async () => {
    const result = await run(['--apply'], {
      KB_BACKLOG_PROJECT: 'proj-X',
      KB_BACKLOG_ALLOW_WRITE: '',
      KB_BACKLOG_BACKUP_VERIFIED: '1',
    });

    expect(result.code).toBe(2);
    expect(result.stderr).toContain('KB_BACKLOG_WRITE_NOT_ALLOWED');
  });

  it('REFUSES an APPLY without KB_BACKLOG_BACKUP_VERIFIED=1', async () => {
    const result = await run(['--apply'], {
      KB_BACKLOG_PROJECT: 'proj-X',
      KB_BACKLOG_ALLOW_WRITE: '1',
      KB_BACKLOG_BACKUP_VERIFIED: '',
    });

    expect(result.code).toBe(2);
    expect(result.stderr).toContain('KB_BACKLOG_BACKUP_NOT_VERIFIED');
  });

  it('prints the self-proving header as the FIRST stdout line', async () => {
    const result = await run(['--dry-run'], { KB_BACKLOG_PROJECT: 'proj-X' });

    const first = result.stdout.split('\n')[0];
    expect(first.startsWith('argv: [')).toBe(true);
    expect(first).toContain('mode: PLAN');
    expect(first).toContain('KB_BACKLOG_PROJECT=proj-X');
  });
});
