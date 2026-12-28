/**
 * Client-side Safe Write Path & Sandbox Exec tools for PiAgentSessionHost:
 *  1) wrapWriteToolsWithStagedPatch: executes `edit`/`write` 100% LOCALLY on the
 *     client workspace with ancestor `realpath` containment, approval gating
 *     when `enginePin.runId` is active, and atomic tmp+rename writes (NEVER sends
 *     workspace file writes to the backend server).
 *  2) buildSandboxExecTool: exposes `sandbox_exec` on the client sandbox.
 */

import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import type { ToolDefinition } from '@earendil-works/pi-coding-agent';
import type { PatchApprovalGate, StagedPatchExecutionResult, StagedPatchStageResult } from '../../pi-agent/engine-patch-bridge.js';
import type { EngineSessionClientConfig, EngineSessionPin } from '../../pi-agent/engine-session-client.js';
import { SandboxViolationError } from '../sandbox/client-sandbox-constants.js';
import { formatDenial } from './denial-message.js';
import { atomicWriteLocalFile, resolveContainedWriteTarget } from './local-write-containment.js';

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

function formatPatchOutcome(relPath: string, res: StagedPatchExecutionResult): { content: Array<{ type: 'text'; text: string }>; details: unknown; isError: boolean } {
  if (res.ok && res.status === 'APPLIED') {
    return { content: [{ type: 'text', text: `Local patch applied to ${relPath} (changeSetId=${res.changeSetId})` }], details: res, isError: false };
  }
  const denied = res.status === 'DISCARDED';
  const text = formatDenial({
    what: denied
      ? `Staged patch discarded for ${relPath} (changeSetId=${res.changeSetId ?? 'none'})`
      : `Local write failed for ${relPath}: ${(res.errorCode ?? 'ERROR')} ${(res.errorMessage ?? '')}`.trim(),
    why: denied
      ? 'the patch approval gate rejected the change (no approval was granted)'
      : 'the client workspace guard rejected or could not apply the file change',
    nextStep: denied
      ? 'do not retry the same patch — request approval explicitly or choose a different change.'
      : 'fix the reported path/content condition and retry once; if it persists, report the error instead of looping.',
  });
  return { content: [{ type: 'text', text }], details: { ...res, isError: true }, isError: true };
}

async function askLocalApproval(gate: PatchApprovalGate, staged: StagedPatchStageResult): Promise<'APPROVED' | 'REJECTED'> {
  try {
    const raw = await gate(staged);
    return (typeof raw === 'string' ? raw : raw.decision) === 'APPROVED' ? 'APPROVED' : 'REJECTED';
  } catch {
    return 'REJECTED';
  }
}

async function runLocalGatedMutation(
  opts: SafeWriteToolsOptions, absPath: string, relPath: string, original: string, updated: string, existedBefore: boolean,
): Promise<{ content: Array<{ type: 'text'; text: string }>; details: unknown; isError: boolean }> {
  if (existedBefore && original === updated) {
    return { content: [{ type: 'text', text: `No changes for ${relPath}` }], details: { ok: true, status: 'APPLIED', unchanged: true }, isError: false };
  }
  const changeSetId = randomUUID();
  const approvalId = randomUUID();
  const decision = await askLocalApproval(opts.patchApprovalGate ?? FAIL_CLOSED_GATE, {
    changeSetId, approvalId, status: 'OPEN', filePath: relPath,
  });
  if (decision !== 'APPROVED') {
    return formatPatchOutcome(relPath, { ok: true, status: 'DISCARDED', changeSetId, approvalId });
  }
  const currentDisk = await fs.readFile(absPath, 'utf8').catch(() => '');
  if (sha256Hex(currentDisk) !== sha256Hex(original)) {
    return formatPatchOutcome(relPath, { ok: false, status: 'FAILED', changeSetId, approvalId, errorCode: 'STALE_BASE', errorMessage: `${relPath} changed before write` });
  }
  await atomicWriteLocalFile(absPath, updated);
  return formatPatchOutcome(relPath, { ok: true, status: 'APPLIED', changeSetId, approvalId, newHash: sha256Hex(updated) });
}

function containmentFailure(rawPath: string, err: unknown) {
  const code = err instanceof SandboxViolationError ? err.rule : 'WRITE_ERROR';
  const msg = err instanceof Error ? err.message : String(err);
  return formatPatchOutcome(rawPath || '(empty)', { ok: false, status: 'FAILED', errorCode: code, errorMessage: msg });
}

function wrapEditTool(base: ToolDefinition<any, any>, opts: SafeWriteToolsOptions): ToolDefinition<any, any> {
  return {
    ...base,
    async execute(toolCallId, params, signal, onUpdate, ctx) {
      const p = (params ?? {}) as Record<string, unknown>;
      const rawPath = String(p.path ?? '');
      let target: { absPath: string; relPath: string };
      try { target = resolveContainedWriteTarget(ctx?.cwd || opts.workspaceRoot, rawPath); }
      catch (err) { return containmentFailure(rawPath, err); }
      const pin = opts.getEnginePin();
      if (!pin?.runId) return base.execute(toolCallId, { ...p, path: target.absPath }, signal, onUpdate, ctx);
      const original = await fs.readFile(target.absPath, 'utf8');
      return runLocalGatedMutation(opts, target.absPath, target.relPath, original, applyEditsToContent(original, normalizeEditList(p)), true);
    },
  };
}

function wrapWriteTool(base: ToolDefinition<any, any>, opts: SafeWriteToolsOptions): ToolDefinition<any, any> {
  return {
    ...base,
    async execute(toolCallId, params, signal, onUpdate, ctx) {
      const p = (params ?? {}) as Record<string, unknown>;
      const rawPath = String(p.path ?? '');
      let target: { absPath: string; relPath: string };
      try { target = resolveContainedWriteTarget(ctx?.cwd || opts.workspaceRoot, rawPath); }
      catch (err) { return containmentFailure(rawPath, err); }
      const pin = opts.getEnginePin();
      if (!pin?.runId) return base.execute(toolCallId, { ...p, path: target.absPath }, signal, onUpdate, ctx);
      let existed = true;
      const original = await fs.readFile(target.absPath, 'utf8').catch(() => { existed = false; return ''; });
      return runLocalGatedMutation(opts, target.absPath, target.relPath, original, String(p.content ?? ''), existed);
    },
  };
}

function safeCreateBaseTool(getter: () => ToolDefinition<any, any> | undefined): ToolDefinition<any, any> | undefined {
  try { return getter(); } catch { return undefined; }
}

/** Wrap Pi local `edit` and `write` tools with client-side containment + local approval gate. */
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
