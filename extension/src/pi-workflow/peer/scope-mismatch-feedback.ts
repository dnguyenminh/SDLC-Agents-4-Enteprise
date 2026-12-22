// SA4E-454 Part B: Scope-Mismatch Feedback Loop
// Parses OUT_OF_SCOPE directives from agent replies, records lessons,
// and re-routes out-of-scope workers (max 1 hop, no ping-pong).

import { persistRoutingLesson } from './routing-kb-persist.js';
import type { WorkerFindingsKbPort } from './worker-findings-kb-port.js';
import type { ParallelWorkerResult } from './types.js';
import type { WorkerSpec } from './delegation-types.js';
import { debugLog } from '../../debug-logger.js';

/** Parses OUT_OF_SCOPE directive from agent reply (3 accepted formats). */
export function parseScopeMismatch(reply: string): { suggested: string; reason: string } | undefined {
  // Format 1: OUT_OF_SCOPE: suggested=<role|direct> | reason=<one line>
  const match1 = reply.match(/OUT_OF_SCOPE:\s*suggested=(\S+)\s*\|?\s*reason=(.+)/);
  if (match1) {
    return { suggested: match1[1], reason: match1[2].trim() };
  }
  // Format 1b (abbreviated, from the worker prompt one-liner):
  // OOS s=<role|direct> r=<one line>
  const match1b = reply.match(/OOS\s*s(?:uggested)?=(\S+)\s*r(?:eason)?=(.+)/);
  if (match1b) {
    return { suggested: match1b[1], reason: match1b[2].trim() };
  }
  // Format 2: This task is outside my scope. Correct agent: <role>
  const match2 = reply.match(/This task is outside my scope\. Correct agent:\s*(\S+)/);
  if (match2) {
    return { suggested: match2[1], reason: 'Agent reported out of scope' };
  }
  return undefined;
}

/** Records a scope mismatch lesson into the KB (await for tests, void in prod). */
export async function recordScopeMismatchLesson(opts: {
  wrongRole: string;
  suggested: string;
  task: string;
  reason: string;
  source: string;
  kb?: WorkerFindingsKbPort;
}) {
  const situation = opts.task.substring(0, 80);
  const wrongApproach = `Delegated to ${opts.wrongRole}`;
  const betterApproach = opts.suggested === 'direct'
    ? 'Handle directly (0 subagents)'
    : `Delegate to ${opts.suggested}`;
  await persistRoutingLesson(
    { situation, wrongApproach, betterApproach, evidence: opts.reason, confidence: 'high' },
    opts.source,
    opts.kb,
  );
}

/** Fire-and-forget wrapper for production (never throws). */
export function fireScopeMismatchLesson(opts: {
  wrongRole: string;
  suggested: string;
  task: string;
  reason: string;
  source: string;
  kb?: WorkerFindingsKbPort;
}) {
  void recordScopeMismatchLesson(opts).catch(() => { /* fail-open */ });
}

/**
 * SA4E-454 Part B: detect OUT_OF_SCOPE replies in worker results,
 * record a routing lesson, and re-route the scope to the suggested role
 * (max 1 hop via `reroutedOnce` guard; `suggested=direct` marks skipped).
 *
 * Returns the (possibly mutated) results array — the caller keeps it.
 */
export function handleScopeMismatchReroute(
  results: ParallelWorkerResult[],
  enriched: WorkerSpec[],
  rerouteOpts: {
    callerTabId: string;
    spawnRerouted: (spec: WorkerSpec) => Promise<ParallelWorkerResult[] | undefined>;
  },
): void {
  const reroutedOnce: Set<number> = new Set();
  for (let i = 0; i < results.length; i++) {
    const res = results[i];
    if (!res.output || reroutedOnce.has(i)) continue;
    const mm = parseScopeMismatch(res.output);
    if (!mm) continue;
    const wrongRole = enriched[i]?.role ?? 'unknown';
    const suggested = mm.suggested === 'direct' ? 'direct' : mm.suggested;
    debugLog(`[ScopeMismatch] ${wrongRole} → ${suggested}: ${mm.reason}`);
    fireScopeMismatchLesson({
      wrongRole,
      suggested,
      task: enriched[i]?.task?.substring(0, 120) ?? '',
      reason: mm.reason,
      source: rerouteOpts.callerTabId,
    });
    if (suggested !== 'direct' && !reroutedOnce.has(i)) {
      reroutedOnce.add(i);
      const newSpec: WorkerSpec = { ...enriched[i]!, role: suggested };
      void rerouteOpts.spawnRerouted(newSpec).then((rerouted) => {
        if (rerouted && rerouted.length > 0) results[i] = rerouted[0]!;
      });
    } else if (suggested === 'direct') {
      results[i] = { ...res, status: 'skipped', output: '[OUT_OF_SCOPE: coordinator will handle]', evidenceIds: [] };
    }
  }
}
