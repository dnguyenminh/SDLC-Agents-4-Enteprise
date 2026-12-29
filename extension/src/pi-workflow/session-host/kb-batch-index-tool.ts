/**
 * SA4E-445 — `kb_batch_index` tool: drives DurableJobRunner for long batch
 * document indexing into the KB (e.g. hundreds of files in `documents/`) with
 * per-item checkpoints, pause / resume / cancel, and live status summaries.
 */
import * as fs from 'node:fs';
import { Type } from 'typebox';
import type { AgentTool } from '@earendil-works/pi-agent-core';
import type { ToolDefinition } from '@earendil-works/pi-coding-agent';
import {
  cancelDurableJob,
  listDurableJobs,
  pauseDurableJob,
  registerDurableJobHandler,
  resumeDurableJobBackground,
  startDurableJobBackground,
  summarizeDurableJob,
  getDurableJob,
} from '../jobs/durable-job-registry.js';
import { registerLocalDiscoverableTool } from '../../pi-agent/extensions/local-discovery-tools.js';
import {
  collectKbDocItems,
  createKbDocIndexHandler,
  KB_DOC_INDEX_JOB_KIND,
  type KbDocIngestFn,
} from '../jobs/kb-doc-index-job.js';
import { formatKbBatchStatus, makeKbJobKey, validateControlArgs, type StatusFormatOptions } from './kb-batch-status-format.js';

export const KB_BATCH_INDEX_TOOL_NAME = 'kb_batch_index';

const kbBatchIndexSchema = Type.Object({
  action: Type.Union([
    Type.Literal('start'),
    Type.Literal('status'),
    Type.Literal('pause'),
    Type.Literal('resume'),
    Type.Literal('cancel'),
  ], { description: 'Batch job action: start | status | pause | resume | cancel' }),
  dir: Type.Optional(Type.String({ description: 'Workspace-relative directory to index (default "documents")' })),
  doc_type: Type.Optional(Type.String({ description: 'KB document type (default "REQUIREMENT")' })),
  extensions: Type.Optional(Type.Union([
    Type.Array(Type.String()),
    Type.String(),
  ], { description: 'Optional file extensions filter: array or comma-separated string (default md/txt/rst/adoc/json/yaml)' })),
  job_id: Type.Optional(Type.String({ description: 'Target durable job ID (for status/pause/resume/cancel)' })),
});

const FAILURE_TEXT_RE = /^(Dynamic tool chaining denied|Tool call denied|Blocked:|ERROR\b|PATH_REJECTED_|Validation failed|Snapshot mismatch)/i;

/** Extracts a real failure message from a tool result (including wrapped MCP envelopes). */
function extractToolFailure(res: unknown): string | null {
  if (!res || typeof res !== 'object') return 'empty tool response';
  const r = res as { isError?: boolean; details?: Record<string, unknown>; content?: Array<{ text?: string }> };
  const text = (r.content ?? []).map((c) => c.text ?? '').join(' ').trim();
  if (r.isError) return text || 'tool returned isError';
  if (r.details?.success === false || r.details?.error) {
    return text || String(r.details.error ?? 'tool failed');
  }
  if (FAILURE_TEXT_RE.test(text)) return text.slice(0, 240);
  if (text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text) as {
        error?: unknown; isError?: boolean; success?: boolean; message?: unknown;
        content?: Array<{ text?: string }>;
      };
      if (parsed.isError === true || parsed.success === false || parsed.error) {
        return String(parsed.error ?? parsed.message ?? text).slice(0, 240);
      }
      if (Array.isArray(parsed.content)) {
        const inner = parsed.content.map((c) => c?.text ?? '').join(' ').trim();
        if (FAILURE_TEXT_RE.test(inner)) return inner.slice(0, 240);
      }
    } catch { /* non-JSON text */ }
  }
  return null;
}

/** True when the backend reported `{ status: 'skipped' }` (unchanged content hash). */
function isSkippedResult(res: unknown): boolean {
  if (!res || typeof res !== 'object') return false;
  const text = ((res as { content?: Array<{ text?: string }> }).content ?? []).map((c) => c.text ?? '').join(' ').trim();
  if (!text.startsWith('{')) return false;
  try {
    const p = JSON.parse(text) as { status?: string; content?: Array<{ text?: string }> };
    if (p.status === 'skipped') return true;
    const inner = Array.isArray(p.content) ? p.content.map((c) => c?.text ?? '').join(' ').trim() : '';
    if (inner.startsWith('{')) return (JSON.parse(inner) as { status?: string }).status === 'skipped';
  } catch { /* ignore */ }
  return false;
}

/** Reads the local file so the server never needs a per-project allowlist entry. */
function buildIngestPayload(absPath: string, docType: string): Record<string, unknown> {
  const payload: Record<string, unknown> = { file_path: absPath, type: docType };
  try {
    if (fs.existsSync(absPath)) {
      payload.content_base64 = fs.readFileSync(absPath).toString('base64');
    }
  } catch { /* let backend report unreadable file */ }
  return payload;
}

/** Resolves a live `mem_ingest_file` caller from the session bridge tools. */
export function resolveKbDocIngestFn(bridgeTools: readonly AgentTool[]): KbDocIngestFn {
  const direct = bridgeTools.find((t) => t.name === 'mem_ingest_file');
  const dynamic = bridgeTools.find((t) => t.name === 'execute_dynamic_tool');
  return async (absPath, docType, signal) => {
    if (signal.aborted) throw new Error('aborted');
    const args = buildIngestPayload(absPath, docType);
    if (direct) {
      const res = await direct.execute(`kb-batch-${Date.now()}`, args, signal);
      const err = extractToolFailure(res);
      if (err) throw new Error(err);
      return isSkippedResult(res) ? 'skipped' : 'succeeded';
    }
    if (dynamic) {
      const props = (dynamic.parameters as { properties?: Record<string, unknown> } | undefined)?.properties;
      const key = props && 'tool_name' in props && !('toolName' in props) ? 'tool_name' : 'toolName';
      const res = await dynamic.execute(`kb-batch-${Date.now()}`, { [key]: 'mem_ingest_file', arguments: args }, signal);
      const err = extractToolFailure(res);
      if (err) throw new Error(err);
      return isSkippedResult(res) ? 'skipped' : 'succeeded';
    }
    const available = bridgeTools.map((t) => t.name).sort().join(', ') || '(none)';
    throw new Error(`mem_ingest_file tool is not connected (bridgeTools snapshot: [${available}]) — connect the code-intel MCP server first`);
  };
}

export function createKbBatchIndexTool(
  workspaceRoot: string,
  ingestFile: KbDocIngestFn,
  ownerTabId?: string,
  getStatusOpts?: () => StatusFormatOptions | undefined,
): ToolDefinition<typeof kbBatchIndexSchema, unknown> {
  // Register handler so the Chat Panel Resume button works for this workspace.
  registerDurableJobHandler(KB_DOC_INDEX_JOB_KIND, (root) => createKbDocIndexHandler(root, ingestFile));
  const statusOpts = () => getStatusOpts?.();
  const tool: ToolDefinition<typeof kbBatchIndexSchema, unknown> = {
    name: KB_BATCH_INDEX_TOOL_NAME, label: 'KB Batch Index',
    description: 'Run a durable, resumable background batch job to index documents (e.g. "documents/") into the KB via mem_ingest_file. Checkpoints every file to .code-intel/jobs/<jobId>.json so pause, resume, and cancel never re-index finished files.',
    promptSnippet: 'Start/pause/resume/cancel a durable background KB document indexing job',
    parameters: kbBatchIndexSchema,
    execute: async (_id, params) => {
      try {
        const argError = validateControlArgs(params as unknown as Record<string, unknown>);
        if (argError) return { content: [{ type: 'text' as const, text: `KB_BATCH_INDEX_ERROR: ${argError}` }], isError: true, details: {} };
        if (params.action === 'start') {
          const jobKey = makeKbJobKey(KB_DOC_INDEX_JOB_KIND, params.dir, params.doc_type, params.extensions);
          const jobId = `kb-index-${jobKey}`;
          const existing = await getDurableJob(workspaceRoot, jobId);
          const active = (existing && (existing.status === 'running' || existing.status === 'queued'))
            ? summarizeDurableJob(existing)
            : (await listDurableJobs(workspaceRoot)).find((j) => j.kind === KB_DOC_INDEX_JOB_KIND && (j.status === 'running' || j.status === 'queued'));
          if (active) {
            return { content: [{ type: 'text' as const, text: `STATUS: ALREADY_RUNNING | job_key=${jobKey} | job_id=${active.id}\n${formatKbBatchStatus([active], true, statusOpts())}\nNEXT_ACTION: STOP — do NOT call start again and do NOT loop. Wait for this job to finish and report its current progress to the user.` }], details: { reused: true, jobKey, jobId: active.id } };
          }
          if (existing && existing.status === 'paused' && existing.cursor < existing.total) {
            const pSum = summarizeDurableJob(existing);
            return { content: [{ type: 'text' as const, text: `STATUS: PAUSED_EXISTING | job_key=${jobKey} | job_id=${pSum.id}\n${formatKbBatchStatus([pSum], true, statusOpts())}\nNEXT_ACTION: Call kb_batch_index(action="resume", job_id="${pSum.id}") instead of starting a duplicate job.` }], details: { reused: true, paused: true, jobKey, jobId: pSum.id } };
          }
          const items = collectKbDocItems(workspaceRoot, params.dir, params.doc_type, params.extensions);
          if (items.length === 0) return { content: [{ type: 'text' as const, text: `KB_BATCH_INDEX: no matching document files found in "${params.dir ?? 'documents'}".` }], details: {} };
          const normExts = Array.isArray(params.extensions) ? params.extensions.join(',') : (params.extensions ?? 'default(md,txt,rst,adoc,json,yaml,yml)');
          const scope = { jobKey, dir: (params.dir ?? 'documents').trim() || 'documents', docType: (params.doc_type ?? 'REQUIREMENT').trim().toUpperCase(), extensions: normExts };
          const summary = await startDurableJobBackground(workspaceRoot, { id: jobId, kind: KB_DOC_INDEX_JOB_KIND, ownerTabId, scope, items }, createKbDocIndexHandler(workspaceRoot, ingestFile));
          return { content: [{ type: 'text' as const, text: JSON.stringify({ ok: true, job_key: jobKey, job: summary, next_action: 'Job started in background. STOP and report job_key + job_id to the user — do NOT call start again.' }, null, 2) }], details: { jobKey, jobId } };
        }
        if (params.action === 'status') {
          if (params.job_id) {
            const rec = await getDurableJob(workspaceRoot, params.job_id);
            const summary = rec ? summarizeDurableJob(rec) : null;
            return { content: [{ type: 'text' as const, text: formatKbBatchStatus(summary ? [summary] : [], true, statusOpts()) }], details: {} };
          }
          const jobs = await listDurableJobs(workspaceRoot);
          return { content: [{ type: 'text' as const, text: formatKbBatchStatus(jobs, false, statusOpts()) }], details: {} };
        }
        if (!params.job_id) throw new Error(`job_id is required for action '${params.action}'`);
        if (params.action === 'pause') { pauseDurableJob(workspaceRoot, params.job_id); return { content: [{ type: 'text' as const, text: JSON.stringify({ ok: true, action: 'pause', jobId: params.job_id }) }], details: {} }; }
        if (params.action === 'cancel') { cancelDurableJob(workspaceRoot, params.job_id); return { content: [{ type: 'text' as const, text: JSON.stringify({ ok: true, action: 'cancel', jobId: params.job_id }) }], details: {} }; }
        const resumed = await resumeDurableJobBackground(workspaceRoot, params.job_id, createKbDocIndexHandler(workspaceRoot, ingestFile));
        return { content: [{ type: 'text' as const, text: JSON.stringify({ ok: true, action: 'resume', job: resumed }, null, 2) }], details: {} };
      } catch (err) {
        return { content: [{ type: 'text' as const, text: `KB_BATCH_INDEX_ERROR: ${err instanceof Error ? err.message : String(err)}` }], isError: true, details: {} };
      }
    },
  };
  registerLocalDiscoverableTool({
    name: tool.name,
    description: tool.description,
    inputSchema: tool.parameters as unknown as Record<string, unknown>,
    execute: (id, params) => tool.execute(id, params as any, undefined as any, undefined as any, undefined as any),
  });
  return tool;
}
