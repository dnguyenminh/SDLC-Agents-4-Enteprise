/**
 * The SAFE display form of one blocked `sandbox_exec` call, rendered in the
 * in-chat approval card (control chars shown escaped, every argument and the
 * whole vector length-capped — inline code can be huge).
 */
import type { DangerousArgInfo } from './sandbox-dangerous-confirm.js';

/** The "allow" button label (the only answer that runs the command). */
export const ALLOW_ONCE = 'Allow once';
/** The "deny" button label. */
export const DENY = 'Deny';
/** Max chars of ONE argument in the preview. */
const MAX_ARG_PREVIEW = 160;
/** Max chars of the whole argument preview. */
const MAX_ARGS_PREVIEW = 700;

/** The card content sent to the webview. */
export interface SandboxApprovalDetail {
  title: string;
  executable: string;
  cwd: string;
  args: string;
  rule: string;
  allowLabel: string;
  denyLabel: string;
}

/** One argument made safe to display: control chars escaped, length capped. */
function previewArg(arg: string): string {
  const visible = arg.replace(/\r/g, '\\r').replace(/\n/g, '\\n').replace(/\t/g, '\\t').replace(/[\x00-\x1f\x7f]/g, '?');
  return visible.length > MAX_ARG_PREVIEW ? `${visible.slice(0, MAX_ARG_PREVIEW)}…(${arg.length} chars)` : visible;
}

/** The capped, escaped argument vector. */
export function previewArgs(args: readonly string[]): string {
  const shown = args.map((a) => JSON.stringify(previewArg(a))).join(' ');
  return shown.length > MAX_ARGS_PREVIEW ? `${shown.slice(0, MAX_ARGS_PREVIEW)} …` : shown;
}

/**
 * The approval card of one blocked call.
 * @param info the blocked call (executable, args, rule, detail, cwd)
 */
export function sandboxApprovalDetail(info: DangerousArgInfo): SandboxApprovalDetail {
  return {
    // SA4E-445: tool approvals carry their own title (the sandbox default stays).
    title: info.title ?? `Agent wants to run code blocked by ${info.rule} (${info.detail})`,
    executable: info.executable,
    cwd: info.cwd,
    args: previewArgs(info.args),
    rule: info.rule,
    allowLabel: ALLOW_ONCE,
    denyLabel: DENY,
  };
}
