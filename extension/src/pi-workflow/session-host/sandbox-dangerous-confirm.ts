/**
 * The user approval of ONE `sandbox_exec` call blocked by
 * DANGEROUS_ARG_FORBIDDEN (python -c, node -e, npm exec …).
 *
 * LIVE EVIDENCE (session `01a2a455`, 2026-12-23): 10× DANGEROUS_ARG_FORBIDDEN,
 * 42× sandbox_exec, 23 compactions, 55 min — the model kept retrying a pattern
 * only a human may allow.
 *
 * Answers (in-chat card): once / session (this chat tab) / workspace / global
 * (all workspaces) / deny. The allowance key is `executable + flag` ("node -e").
 * Fail-closed: no confirm callback ⇒ refused; dismissed / throwing / "deny" ⇒
 * refused AND the rule is remembered for the session (no second card).
 * An allowed call re-runs with `skipPolicyValidation`: the forbidden-args rule
 * (and, without a shell, the argument metachar check) is skipped; cwd
 * containment, the allowlist and the executable-name check stay enforced.
 */
import { runSandboxLocal, resolveSandboxCwd, SandboxViolationError } from '../sandbox/client-sandbox.js';
import { formatSandboxRun, sandboxErrorResult, sandboxRefusal, type SandboxToolResult } from './sandbox-exec-results.js';
import type { SandboxCallParams, SandboxExecToolOptions } from './sandbox-exec-tool.js';
import type { SandboxApprovalScope } from './sandbox-approval-types.js';
import { debugError } from '../../debug-logger.js';

/** What the approval card shows. */
export interface DangerousArgInfo {
  executable: string;
  args: string[];
  rule: string;
  detail: string;
  cwd: string;
  /** SA4E-445: optional card title override (tool approvals). */
  title?: string;
}

/** The refusal after the user denied the rule in this session (Contract B: what/why/next). */
export const DENIED_FOR_SESSION_TEXT =
  'User denied DANGEROUS_ARG_FORBIDDEN for this session — the approval policy was exercised and rejected. '
  + 'Next: do not retry this blocked pattern; choose a different valid approach.';

/**
 * Resolve a DANGEROUS_ARG_FORBIDDEN call: refuse, or ask the user and run.
 * @param opts the tool options (confirm callback + session allow/deny sets)
 * @param params the raw call parameters
 * @param args the argument vector (already defaulted)
 * @param timeoutMs the effective timeout
 * @param err the DANGEROUS_ARG_FORBIDDEN violation (its detail is the key: "node -e")
 * @param signal the turn abort signal (an abort while asking counts as Deny)
 */
export async function handleDangerousArg(
  opts: SandboxExecToolOptions, params: SandboxCallParams, args: string[], timeoutMs: number, err: SandboxViolationError,
  signal?: AbortSignal,
): Promise<SandboxToolResult> {
  if (!opts.confirmDangerousArg) return sandboxErrorResult(err);
  if (opts.deniedRules?.has(err.rule)) return sandboxRefusal(DENIED_FOR_SESSION_TEXT, err.rule);
  try {
    // Containment is checked BEFORE asking: an escaping cwd is never offered.
    const cwd = resolveSandboxCwd(opts.workspaceRoot, params.cwd);
    const key = dangerousKeyOf(err);
    const scope = await decide(opts, { executable: params.executable, args, rule: err.rule, detail: key, cwd }, signal);
    if (scope === 'deny') return denyRule(opts, err.rule);
    if (scope === 'session') opts.allowedKeys?.add(key);
    return await runAllowed(opts, params, args, cwd, timeoutMs);
  } catch (inner) {
    return sandboxErrorResult(inner);
  }
}

/** The session allowance first, then the user (a throwing card counts as "deny"). */
async function decide(opts: SandboxExecToolOptions, info: DangerousArgInfo, signal?: AbortSignal): Promise<SandboxApprovalScope> {
  if (opts.allowedKeys?.has(info.detail)) return 'session';
  try {
    return (await opts.confirmDangerousArg!(info, signal)) ?? 'deny';
  } catch (err) {
    debugError('[sandbox_exec] approval request failed — treated as Deny', err as Error);
    return 'deny';
  }
}

/** Run an allowed call; a remaining policy hit surfaces as a real refusal. */
async function runAllowed(
  opts: SandboxExecToolOptions, params: SandboxCallParams, args: string[], cwd: string, timeoutMs: number,
): Promise<SandboxToolResult> {
  const res = await runSandboxLocal(params.executable, args, cwd, timeoutMs, { skipPolicyValidation: true });
  // The other rules still ran inside runSandboxLocal; a hit comes back as
  // `isPolicyError` (exitCode 0) and must not look like a success.
  if (res.isPolicyError) return sandboxRefusal(res.stderr, policyRuleOf(res.stderr));
  return formatSandboxRun(opts.workspaceRoot, cwd, params.cwd, res);
}

/** The allowance key of a violation: `executable + flag` ("node -e"), without the rule prefix. */
export function dangerousKeyOf(err: SandboxViolationError): string {
  const prefix = `${err.rule}: `;
  return err.message.startsWith(prefix) ? err.message.slice(prefix.length) : err.message;
}

/** The rule code at the start of a policy message (`RULE: detail`). */
function policyRuleOf(message: string): string {
  return /^([A-Z_]+):/.exec(message)?.[1] ?? 'SANDBOX_POLICY';
}

/** Remember the denial for the session and refuse (the turn continues). */
function denyRule(opts: SandboxExecToolOptions, rule: string): SandboxToolResult {
  opts.deniedRules?.add(rule);
  return sandboxRefusal(`${rule}: the user denied this command. ${DENIED_FOR_SESSION_TEXT}`, rule);
}
