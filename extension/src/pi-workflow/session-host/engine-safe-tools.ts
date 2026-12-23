/**
 * SA4E-417 & SA4E-424 (Wave 6A) — Engine-backed Safe Write Path & Sandbox Exec
 * tools for PiAgentSessionHost:
 *  1) wrapWriteToolsWithStagedPatch: routes Pi `edit`/`write` through `executeStagedPatch`
 *     when enginePin.runId + engineSessionConfig are active; falls back verbatim when offline.
 *  2) buildSandboxExecTool: exposes `sandbox_exec` -> POST /api/engine/sandbox/exec (fail-closed).
 */

import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { createTwoFilesPatch } from 'diff';
import { Type } from 'typebox';
import type { ToolDefinition } from '@earendil-works/pi-coding-agent';
import { executeStagedPatch, type PatchApprovalGate, type StagedPatchExecutionResult } from '../../pi-agent/engine-patch-bridge.js';
import type { EngineSessionClientConfig, EngineSessionPin } from '../../pi-agent/engine-session-client.js';
import { runSandboxLocal, validateSandboxArgs, resolveSandboxCwd, SandboxViolationError } from '../sandbox/client-sandbox.js';

export const SANDBOX_EXEC_TOOL_NAME = 'sandbox_exec';

export interface SafeWriteToolsOptions {
  workspaceRoot: string;
  engineSessionConfig?: EngineSessionClientConfig;
  getEnginePin: () => EngineSessionPin | undefined;
  patchApprovalGate?: PatchApprovalGate;
  baseEditTool?: ToolDefinition<any, any>;
  baseWriteTool?: ToolDefinition<any, any>;
}

export interface SandboxExecToolOptions {
  /** SA4E-445: client-side sandbox runs on the LIVE workspace files. */
  workspaceRoot: string;
  engineSessionConfig?: EngineSessionClientConfig;
  getEnginePin: () => EngineSessionPin | undefined;
}

const FAIL_CLOSED_GATE: PatchApprovalGate = () => ({
  decision: 'REJECTED', reason: 'No patch approval gate configured (fail-closed)',
});
const sha256Hex = (content: string): string => createHash('sha256').update(content, 'utf8').digest('hex');

function resolveTargetPaths(workspaceRoot: string, rawPath: string): { absPath: string; relPath: string } {
  const absPath = path.isAbsolute(rawPath) ? path.resolve(rawPath) : path.resolve(workspaceRoot, rawPath);
  return { absPath, relPath: path.relative(workspaceRoot, absPath).replace(/\\/g, '/') };
}

function normalizeEditList(params: Record<string, unknown>): Array<{ oldText: string; newText: string }> {
  if (Array.isArray(params.edits)) {
    return params.edits.filter((e): e is { oldText: string; newText: string } =>
      Boolean(e && typeof e === 'object' && typeof (e as { oldText?: unknown }).oldText === 'string' && typeof (e as { newText?: unknown }).newText === 'string'),
    );
  }
  return typeof params.oldText === 'string' && typeof params.newText === 'string'
    ? [{ oldText: params.oldText, newText: params.newText }] : [];
}

function applyEditsToContent(original: string, edits: Array<{ oldText: string; newText: string }>): string {
  if (edits.length === 0) throw new Error('Edit tool input requires at least one replacement');
  const spans = edits.map(({ oldText, newText }) => {
    const idx = original.indexOf(oldText);
    if (idx === -1) throw new Error(`oldText not found in file: ${oldText.slice(0, 60)}`);
    if (original.indexOf(oldText, idx + 1) !== -1) throw new Error(`oldText matched multiple regions: ${oldText.slice(0, 60)}`);
    return { start: idx, end: idx + oldText.length, newText };
  }).sort((a, b) => a.start - b.start);
  let cursor = 0, out = '';
  for (const s of spans) {
    if (s.start < cursor) throw new Error('Overlapping edits are not allowed');
    out += original.slice(cursor, s.start) + s.newText;
    cursor = s.end;
  }
  return out + original.slice(cursor);
}

function formatPatchOutcome(relPath: string, res: StagedPatchExecutionResult): { content: Array<{ type: 'text'; text: string }>; details: unknown } {
  if (res.ok && res.status === 'APPLIED') {
    return { content: [{ type: 'text', text: `Staged patch applied to ${relPath} (changeSetId=${res.changeSetId})` }], details: res };
  }
  const msg = res.status === 'DISCARDED'
    ? `Staged patch discarded for ${relPath} (changeSetId=${res.changeSetId ?? 'none'}): approval rejected`
    : `Staged patch failed for ${relPath}: ${res.errorCode ?? 'ERROR'} ${res.errorMessage ?? ''}`.trim();
  return { content: [{ type: 'text', text: msg }], details: { ...res, isError: true } };
}

async function runStagedFileMutation(
  opts: SafeWriteToolsOptions, pin: EngineSessionPin, relPath: string, original: string, updated: string,
): Promise<{ content: Array<{ type: 'text'; text: string }>; details: unknown }> {
  if (original === updated) {
    return { content: [{ type: 'text', text: `No changes for ${relPath}` }], details: { ok: true, status: 'APPLIED', unchanged: true } };
  }
  const diff = createTwoFilesPatch(relPath, relPath, original, updated, '', '', { context: 3 });
  const res = await executeStagedPatch(
    opts.engineSessionConfig!, pin,
    { filePath: relPath, originalContentHash: sha256Hex(original), diff, expectedNewHash: sha256Hex(updated) },
    opts.patchApprovalGate ?? FAIL_CLOSED_GATE,
  );
  return formatPatchOutcome(relPath, res);
}

function wrapEditTool(base: ToolDefinition<any, any>, opts: SafeWriteToolsOptions): ToolDefinition<any, any> {
  return {
    ...base,
    async execute(toolCallId, params, signal, onUpdate, ctx) {
      const pin = opts.getEnginePin();
      if (!pin?.runId || !opts.engineSessionConfig?.baseUrl?.trim()) {
        return base.execute(toolCallId, params, signal, onUpdate, ctx);
      }
      const p = (params ?? {}) as Record<string, unknown>;
      const { absPath, relPath } = resolveTargetPaths(ctx?.cwd || opts.workspaceRoot, String(p.path ?? ''));
      const original = await fs.readFile(absPath, 'utf8');
      return runStagedFileMutation(opts, pin, relPath, original, applyEditsToContent(original, normalizeEditList(p)));
    },
  };
}

function wrapWriteTool(base: ToolDefinition<any, any>, opts: SafeWriteToolsOptions): ToolDefinition<any, any> {
  return {
    ...base,
    async execute(toolCallId, params, signal, onUpdate, ctx) {
      const pin = opts.getEnginePin();
      if (!pin?.runId || !opts.engineSessionConfig?.baseUrl?.trim()) {
        return base.execute(toolCallId, params, signal, onUpdate, ctx);
      }
      const p = (params ?? {}) as Record<string, unknown>;
      const { absPath, relPath } = resolveTargetPaths(ctx?.cwd || opts.workspaceRoot, String(p.path ?? ''));
      const original = await fs.readFile(absPath, 'utf8').catch(() => '');
      return runStagedFileMutation(opts, pin, relPath, original, String(p.content ?? ''));
    },
  };
}

function safeCreateBaseTool(getter: () => ToolDefinition<any, any> | undefined): ToolDefinition<any, any> | undefined {
  try { return getter(); } catch { return undefined; }
}

/** Wrap Pi local `edit` and `write` tools with approval-gated staged patches when enginePin is active. */
export function wrapWriteToolsWithStagedPatch(
  piCoding: { createEditToolDefinition?: (cwd: string) => ToolDefinition<any, any>; createWriteToolDefinition?: (cwd: string) => ToolDefinition<any, any> } | undefined,
  opts: SafeWriteToolsOptions,
): ToolDefinition<any, any>[] {
  const out: ToolDefinition<any, any>[] = [];
  const baseEdit = opts.baseEditTool ?? safeCreateBaseTool(() => piCoding?.createEditToolDefinition?.(opts.workspaceRoot));
  if (baseEdit) out.push(wrapEditTool(baseEdit, opts));
  const baseWrite = opts.baseWriteTool ?? safeCreateBaseTool(() => piCoding?.createWriteToolDefinition?.(opts.workspaceRoot));
  if (baseWrite) out.push(wrapWriteTool(baseWrite, opts));
  return out;
}

const sandboxExecSchema = Type.Object({
  executable: Type.String({ minLength: 1, description: 'Allowlisted executable (e.g. npm, npx, node, git, vitest, tsc)' }),
  args: Type.Optional(Type.Array(Type.String(), { description: 'Argument vector (shell metacharacters forbidden)' })),
  cwd: Type.Optional(Type.String({ description: 'Workspace-relative working directory' })),
  network_hosts: Type.Optional(Type.Array(Type.String(), { description: 'Optional requested registry hosts' })),
  timeout_ms: Type.Optional(Type.Number({ description: 'Execution timeout in milliseconds (100..30000)' })),
});

async function executeSandboxCall(opts: SandboxExecToolOptions, params: {
  executable: string; args?: string[]; cwd?: string; network_hosts?: string[]; timeout_ms?: number;
}): Promise<{ content: Array<{ type: 'text'; text: string }>; details: unknown }> {
  // SA4E-445: CLIENT-side sandbox — runs on the LIVE workspace files with the
  // full backend security controls (allowlist / forbidden args / shell-metachar /
  // path containment / timeout). No backend round-trip, no stale temp scan dir.
  try {
    const args = params.args ?? [];
    validateSandboxArgs(params.executable, args);
    const cwd = resolveSandboxCwd(opts.workspaceRoot, params.cwd);
    const timeoutMs = typeof params.timeout_ms === 'number' && params.timeout_ms > 0 ? params.timeout_ms : 30000;
    const res = await runSandboxLocal(params.executable, args, cwd, timeoutMs);
    // SA4E-445: surface the EFFECTIVE cwd + an actionable hint on non-zero exit
    // so the model self-corrects (e.g. TS6231 = a path arg doubled the cwd).
    const relCwd = path.relative(opts.workspaceRoot, cwd) || '.';
    const head = `cwd=${relCwd} (workspace-relative: "${params.cwd ?? ''}")`;
    const hint =
      res.exitCode !== 0
        ? `\n[hint] If you passed cwd="<pkg>" AND a path arg like "<pkg>/...", the path is DOUBLED. cwd already IS that directory — run the tool without the path arg (e.g. cwd="backend", args=["tsc","--noEmit"]).`
        : '';
    const body = [`exitCode=${res.exitCode}`, head, res.stdout, res.stderr ? `[stderr]\n${res.stderr}` : '', hint]
      .filter(Boolean)
      .join('\n');
    return { content: [{ type: 'text', text: body }], details: { ok: true, ...res } };
  } catch (err) {
    if (err instanceof SandboxViolationError) {
      const note = err.rule === 'DANGEROUS_ARG_FORBIDDEN'
        ? ' (blocked by sandbox policy — do not retry this blocked pattern; choose a different valid approach).'
        : '';
      return {
        isError: true,
        content: [{ type: 'text', text: `${err.rule}: ${err.message}${note}` }],
        details: { ok: false, errorCode: err.rule, isError: true },
      } as { content: Array<{ type: 'text'; text: string }>; details: unknown };
    }
    return {
      isError: true,
      content: [{ type: 'text', text: `Sandbox spawn error: ${(err as Error).message}` }],
      details: { ok: false, errorCode: 'SPAWN_ERROR', isError: true },
    } as { content: Array<{ type: 'text'; text: string }>; details: unknown };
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
    execute: (_toolCallId, params) => executeSandboxCall(opts, params),
  };
}
