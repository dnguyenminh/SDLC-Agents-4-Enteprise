/**
 * SA4E-445 — CLIENT-side sandbox (extension).
 *
 * Ports the backend sandbox security controls (backend/src/engine/security/sandbox.ts
 * + engine-patch-helpers.ts) to the EXTENSION so `sandbox_exec` runs on the LIVE
 * workspace files (the source of truth) instead of the backend's stale temp
 * scan dir. Controls preserved:
 *   - executable allowlist (ALLOWED_EXECUTABLES)
 *   - forbidden "arbitrary code" args (FORBIDDEN_ARGS: node -e, npm -c, npx -p...)
 *   - shell-metachar guard (no shell concat)
 *   - path containment (cwd must stay inside the workspace)
 *   - timeout (AbortSignal / execFile timeout)
 *   - Windows .cmd/.bat via cmd.exe (CreateProcess cannot launch them directly)
 */
import { execFile } from 'node:child_process';
import * as path from 'node:path';
import * as fs from 'node:fs';
import { resolveContainedPath } from '../../pi-agent/context-retrieval/path-containment.js';

export class SandboxViolationError extends Error {
  constructor(public readonly rule: string, detail: string) {
    super(`${rule}: ${detail}`);
    this.name = 'SandboxViolationError';
  }
}

/** Shell metacharacters — forbidden in executable/args (no shell concat rule). */
export const SHELL_METACHARS = /[;&|`$<>(){}\[\]!\\\n\r]/;

/** SA4E-445 — executables the client sandbox may spawn (bare names only). */
export const ALLOWED_EXECUTABLES: ReadonlySet<string> = new Set([
  'npm', 'npx', 'node', 'python', 'python3', 'mvn', 'gradle', 'git',
  // build/test/lint tools — no arbitrary-code escape (unlike node -e / npm exec):
  // they compile, run the test runner, or lint; all operate on workspace files.
  'tsc', 'vitest', 'jest', 'eslint', 'prettier', 'webpack', 'vite',
]);

/** Per-executable flags/subcommands that turn an allowed tool into arbitrary code execution. */
const FORBIDDEN_ARGS: Record<string, RegExp> = {
  node: /^(-e|-p|--eval|--print|--eval=.*|--print=.*|--input-type(=.*)?|-r|--require(=.*)?)$/,
  python: /^(-[A-Za-z]*c[A-Za-z]*|--command)$/,
  python3: /^(-[A-Za-z]*c[A-Za-z]*|--command)$/,
  git: /^(-c|--exec-path(=.*)?|--upload-pack(=.*)?|--receive-pack(=.*)?|--config-env(=.*)?)$/,
  npm: /^(exec|x|-c|--call(=.*)?|init|create)$/,
  npx: /^(-p|--package(=.*)?|-c|--call(=.*)?)$/,
};

const MAX_BUFFER_BYTES = 10 * 1024 * 1024;

export interface SandboxExecResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  /** SA4E-445 fix #2: true when the command was blocked by sandbox policy (DANGEROUS_ARG_FORBIDDEN, etc.) */
  isPolicyError?: boolean;
}

/** Normalise "npm.cmd"/"git.exe" to "npm"/"git"; paths are never accepted. */
function executableName(executable: string): string {
  if (/[\\/]/.test(executable)) {
    throw new SandboxViolationError('EXECUTABLE_NOT_ALLOWED', `path not accepted: ${executable}`);
  }
  return executable.toLowerCase().replace(/\.(exe|cmd|bat)$/, '');
}

/** SA4E-445 — validate executable allowlist + forbidden args + shell metachars. */
export function validateSandboxArgs(executable: string, args: string[]): void {
  if (SHELL_METACHARS.test(executable)) {
    throw new SandboxViolationError('SHELL_METACHARS_FORBIDDEN', executable);
  }
  const name = executableName(executable);
  if (!ALLOWED_EXECUTABLES.has(name)) {
    // SA4E-445 UAT: a bare "EXECUTABLE_NOT_ALLOWED: find" denial made a worker
    // retry sandbox_exec with other shell binaries 3× → REPETITIVE_TOOL_FAILURE
    // killed its turn. Actionable guidance makes it self-correct on call #1.
    throw new SandboxViolationError(
      'EXECUTABLE_NOT_ALLOWED',
      `${executable} is not in the sandbox allowlist (${[...ALLOWED_EXECUTABLES].join(', ')}). ` +
      `For file discovery/search, call the dedicated find/grep/ls/read tools DIRECTLY ` +
      `(they are already in your toolset) — do not retry sandbox_exec with other shell binaries.`,
    );
  }
  const bad = FORBIDDEN_ARGS[name];
  const hit = bad ? args.find((a) => bad.test(a)) : undefined;
  if (hit !== undefined) throw new SandboxViolationError('DANGEROUS_ARG_FORBIDDEN', `${name} ${hit}`);
  args.forEach((arg, i) => {
    if (SHELL_METACHARS.test(arg)) {
      throw new SandboxViolationError('SHELL_METACHARS_FORBIDDEN', `arg[${i}]=${arg}`);
    }
  });
}

/** SA4E-445 fix #2: error codes that indicate a sandbox policy violation (not a runtime error). */
export const SANDBOX_POLICY_ERROR_CODES = new Set([
  'DANGEROUS_ARG_FORBIDDEN',
  'EXECUTABLE_NOT_ALLOWED',
  'SHELL_METACHARS_FORBIDDEN',
  'SYMLINK_ESCAPE_FORBIDDEN',
  'CWD_NOT_FOUND',
  'CWD_NOT_A_DIRECTORY',
  'ABSOLUTE_PATH_FORBIDDEN',
  'PATH_OUTSIDE_WORKSPACE',
]);

/** SA4E-445 — resolve the sandbox cwd (absolute or relative) with containment. */
export function resolveSandboxCwd(workspaceRoot: string, relCwd?: string): string {
  if (!relCwd) return fs.realpathSync(workspaceRoot);
  const abs = path.isAbsolute(relCwd) ? path.resolve(relCwd) : path.resolve(workspaceRoot, relCwd);
  // extension resolveContainedPath(rootDir, candidatePath)
  const contained = resolveContainedPath(workspaceRoot, abs);
  if (!contained) throw new SandboxViolationError('SYMLINK_ESCAPE_FORBIDDEN', relCwd);
  // SA4E-445 (UAT 00:15): a contained-but-non-existent cwd silently spawns in a
  // missing dir → the model sees a confusing TS6231 / ENOENT and retries the
  // same wrong command. Fail fast with an actionable message instead.
  let stat: fs.Stats;
  try {
    stat = fs.statSync(contained);
  } catch {
    throw new SandboxViolationError(
      'CWD_NOT_FOUND',
      `cwd '${relCwd}' does not exist (resolved to ${contained}). ` +
        `cwd is RELATIVE TO THE WORKSPACE ROOT and is ALREADY the directory the command runs in — ` +
        `do NOT also prefix path args with it (e.g. with cwd="backend", run tsc --noEmit, NOT tsc --noEmit backend).`,
    );
  }
  if (!stat.isDirectory()) {
    throw new SandboxViolationError('CWD_NOT_A_DIRECTORY', `cwd '${relCwd}' is not a directory (${contained}).`);
  }
  return contained;
}

/** SA4E-445 — resolve the real executable (PATH + PATHEXT) for the platform. */
function resolveExecutableForPlatform(executable: string): string {
  if (process.platform !== 'win32') return executable;
  if (/[\\/]/.test(executable)) return executable;
  const exts = (process.env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean);
  const dirs = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean);
  const candidates = [...exts.map((e) => executable + e), executable];
  for (const dir of dirs) {
    for (const cand of candidates) {
      const full = path.join(dir, cand);
      try { if (fs.existsSync(full)) return full; } catch { /* ignore */ }
    }
  }
  return executable;
}

/** Quote a single argument for a cmd.exe /c command line. */
function quoteCmdArg(arg: string): string {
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
export function runSandboxLocal(
  executable: string, args: string[], cwd: string, timeoutMs: number
): Promise<SandboxExecResult> {
  // SA4E-445 fix #2: validate BEFORE spawning — policy violations return
  // isPolicyError=true so the loop guard treats them as failures
  try {
    validateSandboxArgs(executable, args);
  } catch (err) {
    if (err instanceof SandboxViolationError && SANDBOX_POLICY_ERROR_CODES.has(err.rule)) {
      const msg = `${err.rule}: ${err.message}`;
      return Promise.resolve({
        exitCode: 0,
        stdout: '',
        stderr: msg,
        isPolicyError: true,
      });
    }
    throw err;
  }
  const resolved = resolveExecutableForPlatform(executable);
  const isCmdShim = process.platform === 'win32' && /\.(cmd|bat)$/i.test(resolved);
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