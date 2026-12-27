/**
 * SA4E-445 — CLIENT-side sandbox (extension) — Constants & Types.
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

export { FORBIDDEN_ARGS, MAX_BUFFER_BYTES };
export { resolveContainedPath } from '../../pi-agent/context-retrieval/path-containment.js';