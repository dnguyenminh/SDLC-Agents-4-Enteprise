/**
 * SA4E-417/424 + SA4E-445 — the `sandbox_exec` custom tool (CLIENT sandbox on
 * the LIVE workspace, fail-closed). Moved out of engine-safe-tools.ts (200-line
 * limit); engine-safe-tools.ts re-exports the public names.
 *
 * DANGEROUS_ARG_FORBIDDEN (python -c, node -e, …) may be confirmed by the user
 * ("Allow once" / "Deny", see sandbox-dangerous-confirm.ts). Every other rule
 * (allowlist, shell metachars, path containment) stays fail-closed.
 */
import { Type } from 'typebox';
import type { ToolDefinition } from '@earendil-works/pi-coding-agent';
import type { EngineSessionClientConfig, EngineSessionPin } from '../../pi-agent/engine-session-client.js';
import { runSandboxLocal, validateSandboxArgs, resolveSandboxCwd, SandboxViolationError } from '../sandbox/client-sandbox.js';
import { handleDangerousArg, type DangerousArgInfo } from './sandbox-dangerous-confirm.js';
import type { SandboxApprovalScope } from './sandbox-approval-types.js';
import { formatSandboxRun, sandboxErrorResult, type SandboxToolResult } from './sandbox-exec-results.js';

export const SANDBOX_EXEC_TOOL_NAME = 'sandbox_exec';

export interface SandboxExecToolOptions {
  /** SA4E-445: client-side sandbox runs on the LIVE workspace files. */
  workspaceRoot: string;
  engineSessionConfig?: EngineSessionClientConfig;
  getEnginePin: () => EngineSessionPin | undefined;
  /** Ask the user how to treat ONE DANGEROUS_ARG_FORBIDDEN call. Absent ⇒ fail-closed. */
  confirmDangerousArg?: (info: DangerousArgInfo, signal?: AbortSignal) => Promise<SandboxApprovalScope>;
  /** Rules the user already denied in this session (no second card). */
  deniedRules?: Set<string>;
  /** Keys (`executable + flag`) the user allowed for this chat session. */
  allowedKeys?: Set<string>;
}

/** The validated call parameters of one `sandbox_exec`. */
export interface SandboxCallParams {
  executable: string; args?: string[]; cwd?: string; network_hosts?: string[]; timeout_ms?: number;
}

const sandboxExecSchema = Type.Object({
  executable: Type.String({ minLength: 1, description: 'Allowlisted executable (e.g. npm, npx, node, git, vitest, tsc)' }),
  args: Type.Optional(Type.Array(Type.String(), { description: 'Argument vector (shell metacharacters forbidden)' })),
  cwd: Type.Optional(Type.String({ description: 'Workspace-relative working directory' })),
  network_hosts: Type.Optional(Type.Array(Type.String(), { description: 'Optional requested registry hosts' })),
  timeout_ms: Type.Optional(Type.Number({ description: 'Execution timeout in milliseconds (100..30000)' })),
});

/** The effective timeout (default 30 s). */
function timeoutOf(params: SandboxCallParams): number {
  return typeof params.timeout_ms === 'number' && params.timeout_ms > 0 ? params.timeout_ms : 30000;
}

/** Run one call: validate → resolve cwd (containment) → spawn. */
async function executeSandboxCall(opts: SandboxExecToolOptions, params: SandboxCallParams, signal?: AbortSignal): Promise<SandboxToolResult> {
  const args = params.args ?? [];
  try {
    validateSandboxArgs(params.executable, args);
    const cwd = resolveSandboxCwd(opts.workspaceRoot, params.cwd);
    const res = await runSandboxLocal(params.executable, args, cwd, timeoutOf(params));
    return formatSandboxRun(opts.workspaceRoot, cwd, params.cwd, res);
  } catch (err) {
    if (err instanceof SandboxViolationError && err.rule === 'DANGEROUS_ARG_FORBIDDEN') {
      return handleDangerousArg(opts, params, args, timeoutOf(params), err, signal);
    }
    return sandboxErrorResult(err);
  }
}

/** Build the `sandbox_exec` custom tool routing commands through the CLIENT sandbox (live files, fail-closed). */
export function buildSandboxExecTool(opts: SandboxExecToolOptions): ToolDefinition<typeof sandboxExecSchema, unknown> {
  return {
    name: SANDBOX_EXEC_TOOL_NAME,
    label: 'Sandbox Exec',
    description:
      'Run an allowlisted build/test command on the LIVE workspace (client-side sandbox; shell metacharacters and arbitrary-code flags forbidden). ' +
      'ALLOWED: npm, npx, node, tsc, vitest, jest, eslint, prettier, webpack, vite, python, mvn, gradle, git. ' +
      'NOT allowed: bash/sh/cmd/powershell (no shell). ' +
      'cwd is a WORKSPACE-RELATIVE directory and is ALREADY the directory the command runs in — do NOT also prefix path args with it ' +
      '(e.g. with cwd="backend", run args=["tsc","--noEmit"], NOT ["tsc","--noEmit","backend"]). ' +
      'To typecheck a package use executable="npx", args=["tsc","--noEmit"], cwd="<pkg>".',
    promptSnippet: 'Run allowlisted build/test commands (npm/npx/node/tsc/vitest) on live files',
    parameters: sandboxExecSchema,
    execute: (_toolCallId, params, signal) => executeSandboxCall(opts, params, signal) as never,
  };
}
