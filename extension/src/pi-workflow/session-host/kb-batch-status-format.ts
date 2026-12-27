/**
 * Status formatter, XML-leak sanitizer, and parametric payload capper for
 * `kb_batch_index` (extracted to keep `kb-batch-index-tool.ts` <= 200 lines).
 */
import { createHash } from 'node:crypto';
import {
  deriveBudgetSnapshot,
  resolveBudgetPolicy,
  type BudgetPolicy,
} from '../../pi-agent/parametric-budget.js';
import type { DurableJobSummary } from '../jobs/durable-job-registry.js';
import { sanitizeStructuredXmlArg } from './parametric-guards.js';

/** Deterministic idempotency key for (kind, dir, doc_type, extensions) — prevents duplicate jobs. */
export function makeKbJobKey(kind: string, dir?: string, docType?: string, extensions?: string[] | string): string {
  const normDir = (dir ?? 'documents').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').toLowerCase() || 'documents';
  const normType = (docType ?? 'REQUIREMENT').trim().toUpperCase();
  const rawExts = Array.isArray(extensions) ? extensions : typeof extensions === 'string' ? extensions.split(',') : [];
  const extsKey = rawExts.map((e) => e.trim().toLowerCase().replace(/^\./, '')).filter(Boolean).sort().join(',');
  return createHash('sha256').update(`${kind}|${normDir}|${normType}|${extsKey}`).digest('hex').slice(0, 12);
}

export interface StatusFormatOptions {
  nCtx?: number;
  maxTokens?: number;
  staticTokens?: number;
  summaryTokens?: number;
  cEff?: number;
  policy?: Partial<BudgetPolicy>;
}

/** Validate structured control arguments against leaked XML tool tags. */
export function validateControlArgs(params: Record<string, unknown>): string | null {
  for (const key of ['action', 'dir', 'doc_type', 'job_id']) {
    const val = params[key];
    if (typeof val !== 'string') continue;
    const res = sanitizeStructuredXmlArg(val);
    if (!res.ok) return `Invalid argument '${key}': ${res.reason}`;
  }
  return null;
}

/** Derive the parametric max character budget for a status response. */
export function resolveStatusMaxChars(opts?: StatusFormatOptions): number {
  const policy = resolveBudgetPolicy(opts?.policy);
  const snap = deriveBudgetSnapshot({
    nCtx: opts?.nCtx ?? policy.statusFallbackNCtx,
    maxTokens: opts?.maxTokens,
    staticTokens: opts?.staticTokens,
    summaryTokens: opts?.summaryTokens,
    cEff: opts?.cEff,
    policy,
  });
  return Math.max(policy.statusMinChars, snap.statusPayloadMaxChars);
}

/** Format one or more durable job summaries with explicit `STATUS / INTERPRETATION / ERRORS / NEXT_ACTION`. */
export function formatKbBatchStatus(
  jobs: readonly DurableJobSummary[],
  single: boolean,
  opts?: StatusFormatOptions,
): string {
  const policy = resolveBudgetPolicy(opts?.policy);
  const maxChars = resolveStatusMaxChars({ ...opts, policy });
  const target = jobs[0];
  const lines: string[] = [];
  if (!target) {
    lines.push('STATUS: no durable KB indexing jobs found.');
    lines.push('INTERPRETATION: queue is empty.');
    lines.push('ERRORS: none.');
    lines.push('NEXT_ACTION: call kb_batch_index with action="start" to begin indexing.');
    return lines.join('\n');
  }
  const hasSkipped = target.skipped > 0;
  const isRunning = target.status === 'running' || target.status === 'queued';
  const scopeText = target.scope
    ? `key=${target.scope.jobKey ?? '-'} dir=${target.scope.dir ?? '-'} type=${target.scope.docType ?? '-'} exts=${target.scope.extensions ?? '-'}`
    : 'legacy (no scope metadata)';
  lines.push(
    `STATUS: job=${target.id} state=${target.status} progress=${target.cursor}/${target.total} ` +
    `succeeded=${target.succeeded} skipped=${target.skipped} failed=${target.failed}`,
  );
  lines.push(`SCOPE: ${scopeText}`);
  if (!single && jobs.length > 1) {
    lines.push('JOBS_OVERVIEW:');
    for (const j of jobs.slice(0, policy.statusMaxOverviewJobs)) {
      const sc = j.scope ? `dir=${j.scope.dir ?? '-'} exts=${j.scope.extensions ?? '-'} key=${j.scope.jobKey ?? '-'}` : 'legacy';
      lines.push(`- ${j.id} [${j.status}] ${j.cursor}/${j.total} (${sc})`);
    }
  }
  lines.push(
    hasSkipped
      ? 'INTERPRETATION: skipped = unchanged SHA-256 already indexed in KB (NORMAL, not an error).'
      : 'INTERPRETATION: all processed files are newly indexed or pending.',
  );
  if (target.errorCount > 0) {
    const topGroup = target.errorGroups?.[0];
    const detail = topGroup ? `${topGroup.reason} (x${topGroup.count})` : (target.lastError ?? 'see job record');
    lines.push(`ERRORS: ${target.errorCount} — top: ${detail}`);
  } else {
    lines.push('ERRORS: none.');
  }
  lines.push(
    isRunning
      ? 'NEXT_ACTION: STOP — check SCOPE above. If it covers your request, wait/report to user and do NOT call start again.'
      : target.status === 'paused' || target.status === 'failed'
        ? 'NEXT_ACTION: check SCOPE above; if it covers your request, call action="resume" with job_id instead of starting a duplicate.'
        : 'NEXT_ACTION: check SCOPE above; if it covers your request, report completion to the user (no need to re-index).',
  );
  const header = lines.join('\n');
  const rawJson = JSON.stringify(
    single ? { ok: true, job: target } : { ok: true, jobs: jobs.slice(0, policy.statusMaxOverviewJobs) },
    null,
    2,
  );
  const full = `${header}\n\n${rawJson}`;
  if (full.length <= maxChars) return full;
  const avail = Math.max(policy.statusJsonMinChars, maxChars - header.length - policy.statusTruncateOverheadChars);
  return `${header}\n\n${rawJson.slice(0, avail)}\n... [truncated to parametric status cap ${maxChars} chars]`;
}
