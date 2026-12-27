/**
 * SA4E-445 — client-side sandbox tests.
 * Controls: executable allowlist, forbidden args, shell metachars, path
 * containment, timeout; plus a real local execution (node --version).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  validateSandboxArgs, resolveSandboxCwd, runSandboxLocal, SandboxViolationError,
} from '../client-sandbox.js';

describe('SA4E-445 client sandbox — validateSandboxArgs', () => {
  it('allows an allowlisted executable with safe args', () => {
    expect(() => validateSandboxArgs('node', ['--version'])).not.toThrow();
    expect(() => validateSandboxArgs('npm', ['test'])).not.toThrow();
    expect(() => validateSandboxArgs('npx', ['tsc', '--noEmit'])).not.toThrow();
  });

  it('rejects a non-allowlisted executable', () => {
    expect(() => validateSandboxArgs('bash', [])).toThrow(SandboxViolationError);
    expect(() => validateSandboxArgs('curl', [])).toThrow(/EXECUTABLE_NOT_ALLOWED/);
  });

  // SA4E-445 UAT: a bare denial made a worker retry shell binaries 3× and die
  // on REPETITIVE_TOOL_FAILURE — the denial must point at the dedicated tools.
  it('denial message guides the model to the dedicated find/grep tools', () => {
    expect(() => validateSandboxArgs('find', ['src', '-name', 'x'])).toThrow(/dedicated find\/grep\/ls\/read tools DIRECTLY/);
    expect(() => validateSandboxArgs('find', [])).toThrow(/do not retry sandbox_exec/);
  });

  it('rejects an executable path (no absolute/relative paths)', () => {
    expect(() => validateSandboxArgs('./node', [])).toThrow(/EXECUTABLE_NOT_ALLOWED/);
  });

  it('rejects forbidden "arbitrary code" args', () => {
    expect(() => validateSandboxArgs('node', ['-e', 'code'])).toThrow(/DANGEROUS_ARG_FORBIDDEN/);
    expect(() => validateSandboxArgs('npm', ['exec', 'x'])).toThrow(/DANGEROUS_ARG_FORBIDDEN/);
    expect(() => validateSandboxArgs('npx', ['-p', 'pkg'])).toThrow(/DANGEROUS_ARG_FORBIDDEN/);
  });

  it('rejects shell metacharacters in args', () => {
    expect(() => validateSandboxArgs('node', ['a;b'])).toThrow(/SHELL_METACHARS_FORBIDDEN/);
    expect(() => validateSandboxArgs('node', ['a&&b'])).toThrow(/SHELL_METACHARS_FORBIDDEN/);
  });
});

describe('SA4E-445 client sandbox — resolveSandboxCwd', () => {
  let root: string;
  beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-sbx-')); fs.mkdirSync(path.join(root, 'sub'), { recursive: true }); });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('resolves a relative cwd inside the workspace', () => {
    expect(resolveSandboxCwd(root, 'sub')).toBe(fs.realpathSync(path.join(root, 'sub')));
  });

  it('accepts an absolute cwd inside the workspace', () => {
    expect(resolveSandboxCwd(root, path.join(root, 'sub'))).toBe(fs.realpathSync(path.join(root, 'sub')));
  });

  it('rejects a cwd outside the workspace', () => {
    expect(() => resolveSandboxCwd(root, '../escape')).toThrow(SandboxViolationError);
  });

  // SA4E-445 (UAT 00:15): a contained-but-missing cwd used to silently spawn in
  // a missing dir → the model saw TS6231 and retried the same wrong command.
  it('rejects a non-existent cwd with an actionable message', () => {
    expect(() => resolveSandboxCwd(root, 'does-not-exist')).toThrow(/CWD_NOT_FOUND/);
    expect(() => resolveSandboxCwd(root, 'does-not-exist')).toThrow(/do NOT also prefix path args/);
  });

  it('rejects a cwd that is a file, not a directory', () => {
    const file = path.join(root, 'afile.txt');
    fs.writeFileSync(file, 'x');
    expect(() => resolveSandboxCwd(root, 'afile.txt')).toThrow(/CWD_NOT_A_DIRECTORY/);
  });
});

describe('SA4E-445 client sandbox — runSandboxLocal', () => {
  it('runs node --version locally (exit 0)', async () => {
    const res = await runSandboxLocal('node', ['--version'], process.cwd(), 10000);
    expect(res.exitCode).toBe(0);
    expect(res.stdout).toMatch(/v\d+\./);
  });

  it('returns non-zero exit for a failing command', async () => {
    // `node -e` is a FORBIDDEN arg (SA4E-445 fix #2) — run a script file instead.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sbx-exit-'));
    try {
      fs.writeFileSync(path.join(dir, 'fail.js'), 'process.exit(3);');
      const res = await runSandboxLocal('node', ['fail.js'], dir, 10000);
      expect(res.exitCode).toBe(3);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  it('reports a forbidden arg as a policy error (exit 0 + isPolicyError, never spawned)', async () => {
    const res = await runSandboxLocal('node', ['-e', 'process.exit(3)'], process.cwd(), 10000);
    expect(res.isPolicyError).toBe(true);
    expect(res.stderr).toContain('DANGEROUS_ARG_FORBIDDEN');
  });
});