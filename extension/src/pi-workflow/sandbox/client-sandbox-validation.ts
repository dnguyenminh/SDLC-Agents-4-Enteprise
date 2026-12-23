/**
 * SA4E-445 — CLIENT-side sandbox (extension) — Validation logic.
 */
import { SandboxViolationError } from './client-sandbox-constants.js';
import { SHELL_METACHARS, ALLOWED_EXECUTABLES, FORBIDDEN_ARGS } from './client-sandbox-constants.js';
export { SANDBOX_POLICY_ERROR_CODES } from './client-sandbox-constants.js';

/** Normalise "npm.cmd"/"git.exe" to "npm"/"git"; paths are never accepted. */
export function executableName(executable: string): string {
  if (/[\\/]/.test(executable)) {
    throw new SandboxViolationError('EXECUTABLE_NOT_ALLOWED', `path not accepted: ${executable}`);
  }
  return executable.toLowerCase().replace(/\.(exe|cmd|bat)$/, '');
}

/** Options of one validation. */
export interface SandboxValidationOptions {
  /**
   * Skip the FORBIDDEN_ARGS check (DANGEROUS_ARG_FORBIDDEN) — set solely after
   * the user ALLOWED the call in the chat. The executable allowlist and the
   * metachar check of the EXECUTABLE name are ALWAYS enforced.
   */
  allowDangerousArgs?: boolean;
  /**
   * Skip the metachar check of the ARGUMENTS — set solely together with an
   * allowed call that spawns WITHOUT a shell (execFile shell:false, not a
   * .cmd/.bat shim). Without a shell an argument is opaque data: inline code
   * (`node -e "require('fs');…"`) always contains `( ) ; '`, so the old rule
   * blocked every allowed call ("Allow" ran nothing — live 2026-12-24 04:08).
   */
  allowArgMetachars?: boolean;
}

/** SA4E-445 — validate executable allowlist + forbidden args + shell metachars. */
export function validateSandboxArgs(executable: string, args: string[], opts: SandboxValidationOptions = {}): void {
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
  const bad = opts.allowDangerousArgs === true ? undefined : FORBIDDEN_ARGS[name];
  const hit = bad ? args.find((a) => bad.test(a)) : undefined;
  if (hit !== undefined) throw new SandboxViolationError('DANGEROUS_ARG_FORBIDDEN', `${name} ${hit}`);
  if (opts.allowArgMetachars === true) return;
  args.forEach((arg, i) => {
    if (SHELL_METACHARS.test(arg)) {
      throw new SandboxViolationError('SHELL_METACHARS_FORBIDDEN', `arg[${i}]=${arg}`);
    }
  });
}

