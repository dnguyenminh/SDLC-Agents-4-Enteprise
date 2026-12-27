/**
 * Shared bridge letting the VS Code command `sdlcAgents.indexWorkspace`
 * (`options.documents`) reuse the EXACT same `kb_batch_index` durable job
 * pipeline (same `jobKey`, `scope`, `collectKbDocItems`, SHA-256 skip, and
 * `mem_ingest_file` MCP tool) as the Chat agent — zero duplicate indexers.
 *
 * Uses `ownerTabId: 'command:indexWorkspace'` so the in-chat banner does NOT
 * pop up inside unrelated chat tabs, while streaming live progress into the
 * VS Code OutputChannel (and keeping the job visible in Sidebar → Jobs).
 */
import * as fs from 'node:fs';
import { getBackendUrl } from '../../config/backend-url';
import { getProjectId } from '../../extension/registration/project-id';
import {
  getDurableJob,
  listDurableJobs,
  onDurableJobsChanged,
  startDurableJobBackground,
  summarizeDurableJob,
  type DurableJobSummary,
} from '../../pi-workflow/jobs/durable-job-registry';
import {
  collectKbDocItems,
  createKbDocIndexHandler,
  KB_DOC_INDEX_JOB_KIND,
  type KbDocIngestFn,
} from '../../pi-workflow/jobs/kb-doc-index-job';
import { makeKbJobKey } from '../../pi-workflow/session-host/kb-batch-status-format';
import type { ProgressReporter } from './types';

export const COMMAND_JOB_OWNER_ID = 'command:indexWorkspace';
const LOG_EVERY_N_ITEMS = 25;

function makeHttpMcpIngestFn(token?: string): KbDocIngestFn {
  const baseUrl = getBackendUrl().replace(/\/+$/, '');
  return async (absPath, docType, signal) => {
    if (signal.aborted) throw new Error('aborted');
    const args: Record<string, unknown> = { file_path: absPath, type: docType };
    if (fs.existsSync(absPath)) args.content_base64 = fs.readFileSync(absPath).toString('base64');
    const headers: Record<string, string> = { 'Content-Type': 'application/json', 'X-Project-Id': getProjectId() };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const res = await fetch(`${baseUrl}/mcp/tools/call`, {
      method: 'POST', headers, body: JSON.stringify({ tool_name: 'mem_ingest_file', arguments: args }), signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} calling mem_ingest_file`);
    const body = (await res.json()) as { isError?: boolean; error?: { message?: string }; content?: Array<{ text?: string }> };
    if (body.isError || body.error) throw new Error(body.error?.message || 'mem_ingest_file failed');
    const rawText = (body.content ?? []).map((c) => c?.text ?? '').join(' ').trim();
    if (rawText.startsWith('{')) {
      try { if ((JSON.parse(rawText) as { status?: string }).status === 'skipped') return 'skipped'; } catch { /* ignore */ }
    }
    return 'succeeded';
  };
}

function attachOutputLogger(jobId: string, log: (msg: string) => void): void {
  let lastLoggedCursor = -1;
  let lastLoggedErrors = 0;
  let unsub: (() => void) | undefined;
  const emit = (j: DurableJobSummary) => {
    const done = j.status === 'completed' || j.status === 'failed' || j.status === 'cancelled' || j.status === 'paused';
    const progressed = j.cursor - lastLoggedCursor >= LOG_EVERY_N_ITEMS || j.cursor === j.total;
    const newError = j.failed > lastLoggedErrors;
    if (progressed || newError || done) {
      lastLoggedCursor = j.cursor;
      lastLoggedErrors = j.failed;
      const errNote = newError && j.lastErrorItem ? ` | failed: ${j.lastErrorItem} (${j.lastError ?? 'error'})` : '';
      log(`[Documents] ${j.id} [${j.status}] ${j.cursor}/${j.total} (ok=${j.succeeded}, skip=${j.skipped}, fail=${j.failed})${errNote}`);
    }
    if (done && unsub) { unsub(); unsub = undefined; }
  };
  unsub = onDurableJobsChanged((_root, jobs) => {
    const match = jobs.find((j) => j.id === jobId);
    if (match) emit(match);
  });
}

/**
 * Starts (or reuses) the durable `kb-doc-index` job for `documents/` via
 * `mem_ingest_file` MCP tool, streaming progress to the command OutputChannel
 * without popping up an uninvited banner inside open Chat tabs.
 */
export async function runDocumentsViaKbBatchJob(
  root: string,
  report: ProgressReporter,
  token?: string,
  log?: (msg: string) => void,
): Promise<string> {
  const jobKey = makeKbJobKey(KB_DOC_INDEX_JOB_KIND, 'documents', 'REQUIREMENT');
  const jobId = `kb-index-${jobKey}`;
  const existing = await getDurableJob(root, jobId);
  const active = (existing && (existing.status === 'running' || existing.status === 'queued'))
    ? summarizeDurableJob(existing)
    : (await listDurableJobs(root)).find((j) => j.kind === KB_DOC_INDEX_JOB_KIND && (j.status === 'running' || j.status === 'queued'));
  if (active) {
    const msg = `⏳ Documents: reused active job ${active.id} (${active.cursor}/${active.total}, key=${jobKey}).`;
    log?.(`[Documents] ${msg}`);
    report.report({ message: msg });
    return msg;
  }
  const items = collectKbDocItems(root, 'documents', 'REQUIREMENT');
  if (items.length === 0) {
    log?.('[Documents] No matching files found in documents/.');
    return 'ℹ️ Documents: no matching files found in documents/.';
  }
  if (log) attachOutputLogger(jobId, log);
  const scope = { jobKey, dir: 'documents', docType: 'REQUIREMENT', extensions: 'default(md,txt,rst,adoc,json,yaml,yml)' };
  const summary = await startDurableJobBackground(
    root,
    { id: jobId, kind: KB_DOC_INDEX_JOB_KIND, ownerTabId: COMMAND_JOB_OWNER_ID, scope, items },
    createKbDocIndexHandler(root, makeHttpMcpIngestFn(token)),
  );
  const startMsg = `[Documents] Started job ${summary.id} (${summary.total} files, key=${jobKey}) via mem_ingest_file — progress streams below.`;
  log?.(startMsg);
  report.report({ message: `Started ${summary.id} (${summary.total} files)` });
  return `✅ Documents: started durable job ${summary.id} (${summary.total} files, key=${jobKey}) via mem_ingest_file — streaming progress in Output panel.`;
}
