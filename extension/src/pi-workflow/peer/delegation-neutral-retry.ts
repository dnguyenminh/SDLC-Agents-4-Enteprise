/**
 * SA4E-445 JJ27/Q4 — neutral retry spec (no "FAILED" label).
 *
 * Extracted from delegation-specs.ts to keep that file ≤200 lines.
 */
import { coveredFilesBlock } from './delegation-specs.js';
import { WORKER_MAX_FINDINGS } from './worker-budget.js';
import type { RetryContext, WorkerSpec } from './delegation-types.js';

/** Neutral retry task: no "PREVIOUS ATTEMPT FAILED", neutral guidance for unread files. */
export function buildNeutralRetryTask(spec: WorkerSpec, ctx: RetryContext): string {
  return (
    `${spec.task}\n\nPREVIOUSLY READ — re-read only lines/files needed to verify a defect\n` +
    coveredFilesBlock(ctx.filesCovered ?? [], ctx.verifiedReadRanges) +
    `NARROWED SCOPE: stay inside "${spec.scope ?? 'your original scope'}" and report at most ${WORKER_MAX_FINDINGS} findings.\n` +
    `Complete the review of unread files.`
  );
}

/** Neutral retry spec: for clean FINDINGS: 0 with unread files remaining. */
export function buildNeutralRetrySpec(spec: WorkerSpec, ctx: RetryContext = {}): WorkerSpec {
  return {
    role: spec.role,
    title: `${spec.title} (retry)`,
    ...(spec.scope ? { scope: spec.scope } : {}),
    attempt: ctx.attempt ?? (spec.attempt ?? 1) + 1,
    ...(spec.verifier ? { verifier: true } : {}),
    task: buildNeutralRetryTask(spec, ctx),
  };
}