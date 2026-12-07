/**
 * SA4E-445 fix #7 — the AgentRunRegistry CLASS: the shared, QUERYABLE state of
 * every delegated agent run.
 *
 * (Split out of agent-runs.ts — the public API + the singleton stay there.)
 *
 * UAT 2026-11-27 (1 request → 10 workers → 3h51′ → 0 bug confirmed): the
 * coordinator had NO way to know that a scope was already being reviewed.
 * `peer_list` exposes TABS (idle/busy), not WORK (which scope, which files,
 * alive or dead) — so the round-advance re-spawned the same scope every
 * 10 minutes while the first worker was still running.
 *
 * This registry is the system-owned state that closes that gap:
 *   - every spawn OPENS a run (scope + role + attempt + state);
 *   - every terminal transition UPDATES it (finished / dead / cancelled);
 *   - `peer_agents` exposes it so ANY agent can query who owns what.
 *
 * The model NEVER writes this state — the host does (update-then-emit).
 */
import { logger } from '../../logger.js';
import {
  LIVE_AGENT_STATES,
  normalizeScopeKey,
  type AgentDeathKind,
  type AgentRun,
  type AgentRunFilter,
} from './agent-run-types.js';

/** Upper bound of tracked file paths per run (memory guard). */
const MAX_TRACKED_FILES = 200;

/** In-memory store of agent runs (one extension host = one workspace). */
export class AgentRunRegistry {
  private readonly runs = new Map<string, AgentRun>();
  private readonly scopeRuns = new Map<string, Set<string>>();
  private readonly deathCounts = new Map<string, number>();

  /** Open a run and index it under its scope (idempotent per runId). */
  open(run: AgentRun): AgentRun {
    const stored: AgentRun = {
      ...run,
      scope: normalizeScopeKey(run.scope),
      filesCovered: [...run.filesCovered],
      state: run.state || 'spawning',
    };
    this.runs.set(stored.runId, stored);
    this.indexScope(stored);
    return structuredClone(stored);
  }

  private indexScope(run: AgentRun): void {
    const set = this.scopeRuns.get(run.scope) ?? new Set<string>();
    set.add(run.runId);
    this.scopeRuns.set(run.scope, set);
  }

  /** One run (deep copy) or undefined. */
  get(runId: string): AgentRun | undefined {
    const run = this.runs.get(runId);
    return run ? structuredClone(run) : undefined;
  }

  /**
   * SA4E-445 A6 — the run of a worker TAB (the newest one).
   *
   * The `peer_agents` tool exposes the worker TAB id; the coordinator then
   * passed that id to peer_wait / peer_status and got PEER_008 "Unknown peer
   * task". This lookup maps the tab back to the task that was created.
   */
  getByTab(tabId: string): AgentRun | undefined {
    if (!tabId) return undefined;
    const matches = [...this.runs.values()].filter((run) => run.tabId === tabId);
    if (matches.length === 0) return undefined;
    matches.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    return structuredClone(matches[0]);
  }

  /** Runs matching the filter, newest first. */
  list(filter: AgentRunFilter = {}): AgentRun[] {
    return [...this.runs.values()]
      .filter((run) => this.matches(run, filter))
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
      .map((run) => structuredClone(run));
  }

  private matches(run: AgentRun, filter: AgentRunFilter): boolean {
    if (filter.parentTabId && run.parentTabId !== filter.parentTabId) return false;
    if (filter.scope && run.scope !== normalizeScopeKey(filter.scope)) return false;
    if (filter.states && !filter.states.includes(run.state)) return false;
    return true;
  }

  /** The live run that owns a scope — undefined when the scope is free. */
  liveRunForScope(scope: string): AgentRun | undefined {
    const key = normalizeScopeKey(scope);
    const ids = this.scopeRuns.get(key);
    if (!ids) return undefined;
    for (const id of ids) {
      const run = this.runs.get(id);
      if (run && LIVE_AGENT_STATES.has(run.state)) return structuredClone(run);
    }
    return undefined;
  }

  /** Patch a run (state, taskId, tabId, error…). */
  update(runId: string, patch: Partial<AgentRun>): AgentRun | undefined {
    const run = this.runs.get(runId);
    if (!run) return undefined;
    Object.assign(run, patch);
    if (patch.filesCovered) run.filesCovered = [...patch.filesCovered];
    return structuredClone(run);
  }

  /** Mark a run finished (reply received). */
  markFinished(runId: string): AgentRun | undefined {
    // SA4E-445 fix #7: the death budget counts CONSECUTIVE deaths — a scope
    // that was covered successfully starts a fresh budget.
    // SA4E-445: only reset when this is the LATEST attempt of the scope — a
    // late collector of an OLD attempt must not revive a scope whose newest
    // attempt already died (that would exceed MAX_CONSECUTIVE_DEATHS_PER_SCOPE).
    const run = this.runs.get(runId);
    if (run && run.attempt >= this.latestAttemptForScope(run.scope)) this.deathCounts.set(run.scope, 0);
    return this.update(runId, { state: 'finished', endedAt: new Date().toISOString() });
  }

  /** The highest attempt number recorded for a scope (0 when unknown). */
  private latestAttemptForScope(scope: string): number {
    let max = 0;
    for (const id of this.scopeRuns.get(normalizeScopeKey(scope)) ?? new Set<string>()) {
      const run = this.runs.get(id);
      if (run && run.attempt > max) max = run.attempt;
    }
    return max;
  }

  /**
   * Mark a run dead and count the consecutive death of its scope.
   *
   * SA4E-445 reviewer fix #2 — the terminal transition is IDEMPOTENT. The
   * watchdog marks the run dead at the cut and the caller marks it dead AGAIN
   * when the rejected turn settles: the second call counted a SECOND death
   * (it burned the retry budget of the scope and blocked the one legitimate
   * retry) and DOWNGRADED the death kind ('crashed' → 'rejected'). The FIRST
   * death record wins; a duplicate only logs.
   */
  markDead(runId: string, kind: AgentDeathKind, error?: string): AgentRun | undefined {
    const run = this.runs.get(runId);
    if (!run) return undefined;
    if (run.state === 'dead') return this.keepFirstDeath(run);
    const deaths = (this.deathCounts.get(run.scope) ?? 0) + 1;
    this.deathCounts.set(run.scope, deaths);
    logger.warn('[AgentRuns] agent died', { runId, scope: run.scope, attempt: run.attempt, kind, deaths });
    return this.update(runId, { state: 'dead', deathKind: kind, error, endedAt: new Date().toISOString() });
  }

  /** A duplicate death transition — the first record wins (no new death counted). */
  private keepFirstDeath(run: AgentRun): AgentRun {
    logger.warn('[AgentRuns] duplicate death transition ignored', {
      runId: run.runId, scope: run.scope, deathKind: run.deathKind, deaths: this.deathCounts.get(run.scope) ?? 0,
    });
    return structuredClone(run);
  }

  /** Consecutive deaths recorded for a scope. */
  deathCount(scope: string): number {
    return this.deathCounts.get(normalizeScopeKey(scope)) ?? 0;
  }

  /** Files already inspected by every run of a scope (used to narrow a retry). */
  filesForScope(scope: string): string[] {
    const ids = this.scopeRuns.get(normalizeScopeKey(scope)) ?? new Set<string>();
    const files = new Set<string>();
    for (const id of ids) {
      for (const file of this.runs.get(id)?.filesCovered ?? []) files.add(file);
    }
    return [...files];
  }

  /** Attach files an agent already read (dedup, bounded). */
  recordFiles(runId: string, files: readonly string[]): void {
    const run = this.runs.get(runId);
    if (!run || files.length === 0) return;
    const merged = new Set(run.filesCovered);
    for (const file of files) merged.add(file);
    run.filesCovered = [...merged].slice(0, MAX_TRACKED_FILES);
  }

  /** Drop every run (teardown / tests). */
  reset(): void {
    this.runs.clear();
    this.scopeRuns.clear();
    this.deathCounts.clear();
  }
}
