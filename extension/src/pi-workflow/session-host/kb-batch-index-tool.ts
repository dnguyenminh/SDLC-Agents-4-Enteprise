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
  extensions: Type.Optional(Type.Array(Type.String(), { description: 'Optional file extensions filter (default md/txt/rst/adoc/json/yaml)' })),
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
      const res = await dynamic.execute(
        `kb-batch-${Date.now()}`,
        { toolName: 'mem_ingest_file', arguments: args },
        signal,
      );
      const err = extractToolFailure(res);
      if (err) throw new Error(err);
      return isSkippedResult(res) ? 'skipped' : 'succeeded';
    }
    throw new Error('mem_ingest_file tool is not connected — connect the code-intel MCP server first');
  };
}

function makeJobId(): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  return `kb-index-${stamp}`;
}

export function createKbBatchIndexTool(
  workspaceRoot: string,
  ingestFile: KbDocIngestFn,
  ownerTabId?: string,
): ToolDefinition<typeof kbBatchIndexSchema, unknown> {
  // Register handler so the Chat Panel Resume button works for this workspace.
  registerDurableJobHandler(KB_DOC_INDEX_JOB_KIND, (root) => createKbDocIndexHandler(root, ingestFile));
  const tool: ToolDefinition<typeof kbBatchIndexSchema, unknown> = {
    name: KB_BATCH_INDEX_TOOL_NAME,
    label: 'KB Batch Index',
    description:
      'Run a durable, resumable background batch job to index documents (e.g. "documents/") into the KB via mem_ingest_file. ' +
      'Checkpoints every file to .pi/jobs/<jobId>.json so pause, resume, and cancel never re-index finished files.',
    promptSnippet: 'Start/pause/resume/cancel a durable background KB document indexing job',
    parameters: kbBatchIndexSchema,
    execute: async (_id, params) => {
      try {
        if (params.action === 'start') {
          const items = collectKbDocItems(workspaceRoot, params.dir, params.doc_type, params.extensions);
          if (items.length === 0) {
            return { content: [{ type: 'text' as const, text: `KB_BATCH_INDEX: no matching document files found in "${params.dir ?? 'documents'}".` }], details: {} };
          }
          const jobId = makeJobId();
          const handler = createKbDocIndexHandler(workspaceRoot, ingestFile);
          const summary = await startDurableJobBackground(
            workspaceRoot,
            { id: jobId, kind: KB_DOC_INDEX_JOB_KIND, ownerTabId, items },
            handler,
          );
          return {
            content: [{ type: 'text' as const, text: JSON.stringify({ ok: true, job: summary, hint: 'Track progress or Pause/Resume from the Chat right sidebar → Jobs.' }, null, 2) }],
            details: {},
          };
        }
        if (params.action === 'status') {
          if (params.job_id) {
            const rec = await getDurableJob(workspaceRoot, params.job_id);
            const payload = rec ? summarizeDurableJob(rec) : null;
            return { content: [{ type: 'text' as const, text: JSON.stringify({ ok: true, job: payload }, null, 2) }], details: {} };
          }
          const jobs = await listDurableJobs(workspaceRoot);
          return { content: [{ type: 'text' as const, text: JSON.stringify({ ok: true, jobs }, null, 2) }], details: {} };
        }
        if (!params.job_id) throw new Error(`job_id is required for action '${params.action}'`);
        if (params.action === 'pause') {
          pauseDurableJob(workspaceRoot, params.job_id);
          return { content: [{ type: 'text' as const, text: JSON.stringify({ ok: true, action: 'pause', jobId: params.job_id }) }], details: {} };
        }
        if (params.action === 'cancel') {
          cancelDurableJob(workspaceRoot, params.job_id);
          return { content: [{ type: 'text' as const, text: JSON.stringify({ ok: true, action: 'cancel', jobId: params.job_id }) }], details: {} };
        }
        const resumed = await resumeDurableJobBackground(workspaceRoot, params.job_id, createKbDocIndexHandler(workspaceRoot, ingestFile));
        return { content: [{ type: 'text' as const, text: JSON.stringify({ ok: true, action: 'resume', job: resumed }, null, 2) }], details: {} };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { content: [{ type: 'text' as const, text: `KB_BATCH_INDEX_ERROR: ${msg}` }], isError: true, details: {} };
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
