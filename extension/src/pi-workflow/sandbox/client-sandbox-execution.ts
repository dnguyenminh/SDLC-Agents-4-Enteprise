/**
 * SA4E-445 — CLIENT-side sandbox (extension) — Execution logic.
 *
 * SA4E-445 — run a validated command vector LOCALLY (shell:false; cmd.exe only
 * for .cmd/.bat). Never throws for non-zero exit / timeout — resolves with the
 * exit code; throws only for spawn errors (ENOENT).
 *
 * SA4E-445 fix #2: validates args FIRST and returns isPolicyError=true for
 * sandbox policy violations (DANGEROUS_ARG_FORBIDDEN, etc.) so the loop detector
 * can track them as repeated failures even when exitCode=0.
 */
import { execFile } from 'node:child_process';
import * as path from 'node:path';
import * as fs from 'node:fs';
import { SandboxViolationError, type SandboxExecResult } from './client-sandbox-constants.js';
import { SHELL_METACHARS, ALLOWED_EXECUTABLES, FORBIDDEN_ARGS, SANDBOX_POLICY_ERROR_CODES, MAX_BUFFER_BYTES, resolveContainedPath } from './client-sandbox-constants.js';
import { validateSandboxArgs } from './client-sandbox-validation.js';
import { resolveSandboxCwd } from './client-sandbox-cwd.js';

/** Normalise "npm.cmd"/"git.exe" to "npm"/"git"; paths are never accepted. */
export function executableName(executable: string): string {
  if (/[\\/]/.test(executable)) {
    throw new SandboxViolationError('EXECUTABLE_NOT_ALLOWED', `path not accepted: ${executable}`);
  }
  return executable.toLowerCase().replace(/\.(exe|cmd|bat)$/, '');
}

/** SA4E-445 — resolve the real executable (PATH + PATHEXT), preferring .exe/.com over .cmd/.bat shims on win32. */
export function resolveExecutableForPlatform(executable: string): string {
  if (process.platform !== 'win32') return executable;
  if (/[\\/]/.test(executable)) return executable;
  const rawExts = (process.env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean);
  const nonShims = rawExts.filter((e) => !/^\.(cmd|bat)$/i.test(e));
  const shims = rawExts.filter((e) => /^\.(cmd|bat)$/i.test(e));
  const dirs = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean);
  for (const pass of [nonShims, shims, ['']]) {
    for (const dir of dirs) {
      for (const ext of pass) {
        const full = path.join(dir, executable + ext);
        try { if (fs.statSync(full).isFile()) return full; } catch { /* ignore */ }
      }
    }
  }
  return executable;
}

/** True when `resolved` runs through cmd.exe (a .cmd/.bat shim parses metachars). */
export function isCmdShimPath(resolved: string): boolean {
  return process.platform === 'win32' && /\.(cmd|bat)$/i.test(resolved);
}
/** True when `executable` resolves to a .cmd/.bat shim on this platform. */
export function isCmdShimExecutable(executable: string): boolean {
  return isCmdShimPath(resolveExecutableForPlatform(executable));
}
/** Quote a single argument for a cmd.exe /c command line. */
export function quoteCmdArg(arg: string): string {
  if (arg.length === 0) return '""';
  if (!/[\s"]/.test(arg)) return arg;
  return `"${arg.replace(/"/g, '""')}"`;
}

/**
 * SA4E-445 — run a validated command vector LOCALLY (shell:false; cmd.exe only
 * for .cmd/.bat). Never throws for non-zero exit / timeout — resolves with the
 * exit code; throws only for spawn errors (ENOENT).
 *
 * SA4E-445 fix #2: validates args FIRST and returns isPolicyError=true for
 * sandbox policy violations (DANGEROUS_ARG_FORBIDDEN, etc.) so the loop detector
 * can track them as repeated failures even when exitCode=0.
 */
/** Options of one local run. */
export interface RunSandboxOptions {
  /**
   * Default `false` (fail-closed). `true` ONLY after the user ALLOWED a
   * DANGEROUS_ARG_FORBIDDEN call in the chat: it skips the forbidden-args rule
   * and — when NO shell is involved (not a .cmd/.bat shim) — the argument
   * metachar check. The allowlist + executable-name check always run.
   */
  skipPolicyValidation?: boolean;
}

export function runSandboxLocal(
  executable: string, args: string[], cwd: string, timeoutMs: number, options: RunSandboxOptions = {},
): Promise<SandboxExecResult> {
  // SA4E-445 fix #2: validate BEFORE spawning — policy violations return
  // isPolicyError=true so the loop guard treats them as failures
  try {
    const allowed = options.skipPolicyValidation === true;
    validateSandboxArgs(executable, args, { allowDangerousArgs: allowed, allowArgMetachars: allowed && !isCmdShimExecutable(executable) });
  } catch (err) {
    if (err instanceof SandboxViolationError && SANDBOX_POLICY_ERROR_CODES.has(err.rule)) {
      return Promise.resolve({
        exitCode: 0,
        stdout: '',
        stderr: err.message,
        isPolicyError: true,
      });
    }
    throw err;
  }
  const resolved = resolveExecutableForPlatform(executable);
  const isCmdShim = isCmdShimPath(resolved);
  const file = isCmdShim ? (process.env.COMSPEC ?? 'cmd.exe') : resolved;
  const cmdArgs = isCmdShim
    ? ['/d', '/s', '/c', [resolved, ...args].map(quoteCmdArg).join(' ')]
    : args;
  return new Promise((resolve, reject) => {
    execFile(file, cmdArgs, {
      cwd, shell: false, timeout: timeoutMs, maxBuffer: MAX_BUFFER_BYTES,
      windowsHide: true, ...(isCmdShim ? { windowsVerbatimArguments: true } : {}),
    }, (err, stdout, stderr) => {
      if (!err) return resolve({ exitCode: 0, stdout: String(stdout), stderr: String(stderr) });
      const code = (err as NodeJS.ErrnoException & { code?: number | string }).code;
      if (typeof code === 'number') return resolve({ exitCode: code, stdout: String(stdout), stderr: String(stderr) });
      if ((err as { killed?: boolean }).killed) return resolve({ exitCode: 124, stdout: String(stdout), stderr: String(stderr) || 'timeout' });
      reject(err);
    });
  });
}