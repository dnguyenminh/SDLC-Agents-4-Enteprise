/**
 * The user confirmation of ONE `sandbox_exec` call blocked by
 * DANGEROUS_ARG_FORBIDDEN (python -c, node -e, npm exec …).
 *
 * LIVE EVIDENCE (session `01a2a455`, 2026-12-23): 10× DANGEROUS_ARG_FORBIDDEN,
 * 42× sandbox_exec, 23 compactions, 55 min — the model kept retrying a pattern
 * only a human may allow.
 *
 * Fail-closed: no confirm callback ⇒ refused; dialog dismissed / "Deny" ⇒
 * refused AND the rule is remembered for the session (no second dialog).
 * "Allow once" re-runs with `skipPolicyValidation` — that skips the forbidden-
 * args rule ONLY; cwd containment was already enforced and the allowlist +
 * shell-metachar guard run again inside `runSandboxLocal`.
 */
import { runSandboxLocal, resolveSandboxCwd, SandboxViolationError } from '../sandbox/client-sandbox.js';
import { formatSandboxRun, sandboxErrorResult, sandboxRefusal, type SandboxToolResult } from './sandbox-exec-results.js';
import type { SandboxCallParams, SandboxExecToolOptions } from './sandbox-exec-tool.js';
import { debugError } from '../../debug-logger.js';

/** What the confirm dialog shows. */
export interface DangerousArgInfo {
  executable: string;
  args: string[];
  rule: string;
  detail: string;
  cwd: string;
}

/** The refusal after the user denied the rule in this session. */
export const DENIED_FOR_SESSION_TEXT =
  'User denied DANGEROUS_ARG_FORBIDDEN for this session — do not retry this blocked pattern.';

/**
 * Resolve a DANGEROUS_ARG_FORBIDDEN call: refuse, or ask the user and run once.
 * @param opts the tool options (confirm callback + session deny set)
 * @param params the raw call parameters
 * @param args the argument vector (already defaulted)
 * @param timeoutMs the effective timeout
 * @param err the DANGEROUS_ARG_FORBIDDEN violation
 */
export async function handleDangerousArg(
  opts: SandboxExecToolOptions, params: SandboxCallParams, args: string[], timeoutMs: number, err: SandboxViolationError,
): Promise<SandboxToolResult> {
  if (!opts.confirmDangerousArg) return sandboxErrorResult(err);
  if (opts.deniedRules?.has(err.rule)) return sandboxRefusal(DENIED_FOR_SESSION_TEXT, err.rule);
  try {
    // Containment is checked BEFORE the dialog: an escaping cwd is never offered.
    const cwd = resolveSandboxCwd(opts.workspaceRoot, params.cwd);
    const allowed = await askUser(opts, { executable: params.executable, args, rule: err.rule, detail: err.message, cwd });
    if (!allowed) return denyRule(opts, err.rule);
    const res = await runSandboxLocal(params.executable, args, cwd, timeoutMs, { skipPolicyValidation: true });
    // The other rules still ran inside runSandboxLocal; a hit comes back as
    // `isPolicyError` (exitCode 0) and must surface as a real refusal.
    if (res.isPolicyError) return sandboxRefusal(res.stderr, policyRuleOf(res.stderr));
    return formatSandboxRun(opts.workspaceRoot, cwd, params.cwd, res);
  } catch (inner) {
    return sandboxErrorResult(inner);
  }
}

/** The rule code at the start of a policy message (`RULE: detail`). */
function policyRuleOf(message: string): string {
  return /^([A-Z_]+):/.exec(message)?.[1] ?? 'SANDBOX_POLICY';
}

/** Ask the user; a throwing dialog counts as "Deny" (fail-closed). */
async function askUser(opts: SandboxExecToolOptions, info: DangerousArgInfo): Promise<boolean> {
  try {
    return (await opts.confirmDangerousArg!(info)) === true;
  } catch (err) {
    debugError('[sandbox_exec] confirm dialog failed — treated as Deny', err as Error);
    return false;
  }
}

/** Remember the denial for the session and refuse (the turn continues). */
function denyRule(opts: SandboxExecToolOptions, rule: string): SandboxToolResult {
  opts.deniedRules?.add(rule);
  return sandboxRefusal(`${rule}: the user denied this command. ${DENIED_FOR_SESSION_TEXT}`, rule);
}
