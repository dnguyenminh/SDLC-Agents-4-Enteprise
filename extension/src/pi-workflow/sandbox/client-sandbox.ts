/**
 * SA4E-445 — CLIENT-side sandbox (extension) — Main entry point.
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
 *
 * Main entry point — re-exports from sub-modules.
 */
export {
  SandboxViolationError,
  SHELL_METACHARS,
  ALLOWED_EXECUTABLES,
  FORBIDDEN_ARGS,
  MAX_BUFFER_BYTES,
  SandboxExecResult,
  SANDBOX_POLICY_ERROR_CODES,
} from './client-sandbox-constants.js';

export {
  executableName,
  validateSandboxArgs,
} from './client-sandbox-validation.js';

export {
  resolveSandboxCwd,
} from './client-sandbox-cwd.js';

export {
  executableName as executableNameExec,
  resolveExecutableForPlatform,
  quoteCmdArg,
  runSandboxLocal,
} from './client-sandbox-execution.js';