/**
 * SA4E-468 / SA4E-479 — the JSON report shapes the `kb:backlog:*` CLIs print (moved verbatim from
 * the scripts so the console job log and the CLI output stay identical).
 */
import { CONTEXT_OVERFLOW_SKIPPED_REASON } from '../../../../task-queue/backlog-cli-contract.js';
import type { BacklogOptions } from './backlog-run.js';

/** The context_overflow policy line of the report. */
function overflowPolicy(o: BacklogOptions): string {
  return o.allowContextOverflow
    ? 'the context_overflow rows are INCLUDED (the operator acknowledged the knob)'
    : CONTEXT_OVERFLOW_SKIPPED_REASON;
}

/** `kb:backlog:drain` output. */
export function drainOutput(report: Record<string, any>, o: BacklogOptions, engine: unknown) {
  return { ...report, contextOverflowPolicy: overflowPolicy(o), concurrency: o.concurrency, engine };
}

/** `kb:backlog:requeue` output (subset of the drain report). */
export function requeueOutput(r: Record<string, any>, o: BacklogOptions, engine: unknown) {
  return {
    requeued: r.requeued, deadLettered: r.deadLettered, skippedTerminal: r.skippedTerminal,
    skippedContextOverflow: r.skippedContextOverflow, skippedDuplicateLive: r.skippedDuplicateLive,
    skippedUnhashable: r.skippedUnhashable, candidates: r.candidates, allowContextOverflow: r.allowContextOverflow,
    contextOverflowPolicy: overflowPolicy(o), failedByClass: r.failedByClass, duplicateLiveTasks: r.duplicateLiveTasks,
    liveRowsWithoutHash: r.liveRowsWithoutHash, measuredAt: r.measuredAt, engine,
  };
}

/** `kb:backlog:hash` output. */
export function hashOutput(report: Record<string, any>, o: BacklogOptions, probe: boolean, engine: unknown) {
  return { ...report, limit: o.limit, limitUnit: 'duplicate groups resolved per pass', probeEnabled: probe, engine };
}
