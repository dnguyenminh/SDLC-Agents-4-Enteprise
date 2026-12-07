/**
 * SA4E-445 — the PHASE TIMINGS of the Real-LLM E2E.
 *
 * The phases of ONE run (the milestones are observed by the watcher):
 *   delegate  = the run start → the first worker was spawned;
 *   work      = the first worker spawn → the last worker finished;
 *   ingest    = the last worker finished → the last KB row was written;
 *   synthesize= the last KB row → the end of the run.
 */
import type { Observation } from './live-e2e-watcher-types.js';

/** ONE phase of the run. */
export interface PhaseSpan {
  name: string;
  sec: number;
}

/** The first observation of a kind (undefined when the kind never happened). */
function firstOf(obs: Observation[], kind: string): Observation | undefined {
  return obs.find((o) => o.kind === kind);
}

/** The last observation of a kind (undefined when the kind never happened). */
function lastOf(obs: Observation[], kind: string): Observation | undefined {
  return [...obs].reverse().find((o) => o.kind === kind);
}

/** The span between two instants (never negative). */
function between(from: number | undefined, to: number | undefined): number {
  if (from === undefined || to === undefined) return 0;
  return Math.max(0, Math.round((to - from) / 1000));
}

/** The phase timings of ONE run (a missing phase is reported as 0s). */
export function phaseSpans(obs: Observation[], startedAt: number): PhaseSpan[] {
  const spawn = firstOf(obs, 'worker:spawn');
  const finish = lastOf(obs, 'worker:finish');
  const kb = lastOf(obs, 'kb:ingest');
  const end = obs.length ? Math.max(...obs.map((o) => o.at)) : startedAt;
  return [
    { name: 'delegate', sec: between(startedAt, spawn?.at) },
    { name: 'work', sec: between(spawn?.at, finish?.at) },
    { name: 'ingest', sec: between(finish?.at, kb?.at) },
    { name: 'synthesize', sec: between(kb?.at, end) },
  ];
}
