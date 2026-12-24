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
import type { ToolDefinition } from '@earendil-works/pi-coding-agent';
import { executeStagedPatch, type PatchApprovalGate, type StagedPatchExecutionResult } from '../../pi-agent/engine-patch-bridge.js';
import type { EngineSessionClientConfig, EngineSessionPin } from '../../pi-agent/engine-session-client.js';
import { formatDenial } from './denial-message.js';

// sandbox_exec moved to sandbox-exec-tool.ts (200-line limit); re-exported for existing imports.
export { SANDBOX_EXEC_TOOL_NAME, buildSandboxExecTool, type SandboxExecToolOptions } from './sandbox-exec-tool.js';

export interface SafeWriteToolsOptions {
  workspaceRoot: string;
  engineSessionConfig?: EngineSessionClientConfig;
  getEnginePin: () => EngineSessionPin | undefined;
  patchApprovalGate?: PatchApprovalGate;
  baseEditTool?: ToolDefinition<any, any>;
  baseWriteTool?: ToolDefinition<any, any>;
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

/**
 * SA4E-445 Contract B: a rejected/failed staged patch is a DENIAL — it must
 * carry `isError: true` at the TOP level (the loop guards read result.isError;
 * a details-only flag is invisible to them) + the 3-part message.
 */
function formatPatchOutcome(relPath: string, res: StagedPatchExecutionResult): { content: Array<{ type: 'text'; text: string }>; details: unknown; isError: boolean } {
  if (res.ok && res.status === 'APPLIED') {
    return { content: [{ type: 'text', text: `Staged patch applied to ${relPath} (changeSetId=${res.changeSetId})` }], details: res, isError: false };
  }
  const denied = res.status === 'DISCARDED';
  const text = formatDenial({
    what: denied
      ? `Staged patch discarded for ${relPath} (changeSetId=${res.changeSetId ?? 'none'})`
      : `Staged patch failed for ${relPath}: ${(res.errorCode ?? 'ERROR')} ${(res.errorMessage ?? '')}`.trim(),
    why: denied
      ? 'the patch approval gate rejected the change (no approval was granted)'
      : 'the engine could not apply the staged patch',
    nextStep: denied
      ? 'do not retry the same patch — request approval explicitly or choose a different change.'
      : 'fix the reported condition and retry once; if it persists, report the error instead of looping.',
  });
  return { content: [{ type: 'text', text }], details: { ...res, isError: true }, isError: true };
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
