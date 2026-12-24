/**
 * The error results of `sandbox_exec` (shared by the tool and the
 * DANGEROUS_ARG_FORBIDDEN confirm flow). Every refusal is `isError: true` so
 * the loop guards count it; none aborts the turn.
 *
 * SA4E-445 Contract B: every refusal is a 3-part message (what = `RULE:
 * detail` — the rule code stays at the START so the repeat-signature scanner
 * and the tests that match `/^RULE/` keep working — why, next).
 */
import * as path from 'node:path';
import { SandboxViolationError } from '../sandbox/client-sandbox.js';
import type { SandboxExecResult } from '../sandbox/client-sandbox-constants.js';
import { formatDenial } from './denial-message.js';

/** The tool result shape of `sandbox_exec`. */
export interface SandboxToolResult {
  content: Array<{ type: 'text'; text: string }>;
  details: unknown;
  isError?: boolean;
}

/** A refusal with `text` and the machine-readable `errorCode`. */
export function sandboxRefusal(text: string, errorCode: string): SandboxToolResult {
  return { isError: true, content: [{ type: 'text', text }], details: { ok: false, errorCode, isError: true } };
}

/** The result of a thrown sandbox/spawn error (fail-closed). */
export function sandboxErrorResult(err: unknown): SandboxToolResult {
  if (err instanceof SandboxViolationError) {
    // `err.message` already starts with `RULE: detail` (SandboxViolationError)
    // — the rule code stays at the message start (Contract B "what").
    return sandboxRefusal(formatDenial({
      what: err.message,
      why: 'sandbox policy forbids this call (fail-closed)',
      nextStep: err.rule === 'DANGEROUS_ARG_FORBIDDEN'
        ? 'the user may allow it once via the confirmation card — otherwise do not retry this blocked pattern; choose a different valid approach.'
        : 'fix the call to satisfy the policy (allowlisted executable, no shell metacharacters, workspace-contained cwd) — do not retry the same blocked pattern.',
    }), err.rule);
  }
  return sandboxRefusal(formatDenial({
    what: `Sandbox spawn error: ${(err as Error).message}`,
    why: 'the sandbox could not start the process',
    nextStep: 'retry once; if it persists, report the error instead of looping.',
  }), 'SPAWN_ERROR');
}

/**
 * Format one run: the EFFECTIVE cwd + an actionable hint on non-zero exit so
 * the model self-corrects (e.g. TS6231 = a path arg doubled the cwd).
 */
export function formatSandboxRun(workspaceRoot: string, cwd: string, relCwd: string | undefined, res: SandboxExecResult): SandboxToolResult {
  const head = `cwd=${path.relative(workspaceRoot, cwd) || '.'} (workspace-relative: "${relCwd ?? ''}")`;
  const hint = res.exitCode !== 0
    ? `\n[hint] If you passed cwd="<pkg>" AND a path arg like "<pkg>/...", the path is DOUBLED. cwd already IS that directory — run the tool without the path arg (e.g. cwd="backend", args=["tsc","--noEmit"]).`
    : '';
  const body = [`exitCode=${res.exitCode}`, head, res.stdout, res.stderr ? `[stderr]\n${res.stderr}` : '', hint]
    .filter(Boolean).join('\n');
  return { content: [{ type: 'text', text: body }], details: { ok: true, ...res } };
}

