// SA4E-454 Part B: Scope-Mismatch Feedback Loop
// Parses OUT_OF_SCOPE directives from agent replies, records lessons,
// and re-routes out-of-scope workers (max 1 hop, no ping-pong).

import { persistRoutingLesson } from './routing-kb-persist.js';
import { tryWorkerFindingsKb, type WorkerFindingsKbPort } from './worker-findings-kb-port.js';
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

/**
 * Fire-and-forget wrapper for production (never throws).
 * SA4E-454 fix: when no explicit KB port is passed, fall back to the
 * adapter-registered global port (`tryWorkerFindingsKb`) so lessons
 * actually reach the live KB instead of being silently skipped.
 */
export function fireScopeMismatchLesson(opts: {
  wrongRole: string;
  suggested: string;
  task: string;
  reason: string;
  source: string;
  kb?: WorkerFindingsKbPort;
}) {
  void recordScopeMismatchLesson({ ...opts, kb: opts.kb ?? tryWorkerFindingsKb() })
    .catch(() => { /* fail-open */ });
}

/**
 * SA4E-454 Part B: detect OUT_OF_SCOPE replies in worker results,
 * record a routing lesson, and re-route the scope to the suggested role
 * (max 1 hop via `reroutedOnce` guard; `suggested=direct` marks skipped).
 *
 * SA4E-454 fix: async + `await Promise.all(pending)` — when this returns,
 * every re-routed `results[i]` already holds the NEW worker's output,
 * so `spawnRound()` never leaks the stale OUT_OF_SCOPE reply.
 */
export async function handleScopeMismatchReroute(
  results: ParallelWorkerResult[],
  enriched: WorkerSpec[],
  rerouteOpts: {
    callerTabId: string;
    spawnRerouted: (spec: WorkerSpec) => Promise<ParallelWorkerResult[] | undefined>;
    /** Optional KB port override (falls back to the adapter's global port). */
    kb?: WorkerFindingsKbPort;
  },
): Promise<void> {
  const reroutedOnce: Set<number> = new Set();
  const pending: Promise<void>[] = [];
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
      kb: rerouteOpts.kb,
    });
    if (suggested === 'direct') {
      // Coordinator handles directly — mark as skipped so the round policy skips it.
      results[i] = { ...res, status: 'skipped', output: '[OUT_OF_SCOPE: coordinator will handle]', evidenceIds: [] };
      continue;
    }
    // Re-route: spawn the suggested role and collect the promise (1-hop guard).
    reroutedOnce.add(i);
    const newSpec: WorkerSpec = { ...enriched[i]!, role: suggested };
    pending.push((async () => {
      const rerouted = await rerouteOpts.spawnRerouted(newSpec);
      if (rerouted && rerouted.length > 0) results[i] = rerouted[0]!;
    })());
  }
  // SA4E-454 fix: await ALL re-route spawns before returning — no race.
  await Promise.all(pending);
}
