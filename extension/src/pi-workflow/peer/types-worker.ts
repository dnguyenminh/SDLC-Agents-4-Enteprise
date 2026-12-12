/**
 * SA4E-369 / SA4E-445 — the PARALLEL WORKER shapes: the worker config, the
 * worker result and the guard verdict.
 * (Split out of types.ts — "separate models" rule, TDD §4.2.)
 */
import type { ModelCapability } from './model-capability-router.js';
import type { PeerError } from './types-task.js';

export interface ParallelWorkerConfig {
  role: string;
  task: string;
  title?: string;
  headless?: boolean;
  timeoutMs?: number;
  model?: string;
  requiredCapability?: ModelCapability;
  /** SA4E-445: verifier workers get a lean host (no skeleton). */
  isVerifier?: boolean;
  /** SA4E-445 P2 (§11.9): read-only review worker (no write/edit/shell). */
  readOnly?: boolean;
}

export interface ParallelWorkerResult {
  workerId: string;
  /**
   * SA4E-445 Z5: the STANDARD child-tab id. `workerId` is kept as an alias
   * so the old callers keep working — every consumer must be able to read
   * the same field on BOTH spawn paths (`peer_spawn_tab` + parallel).
   */
  tabId?: string;
  role: string;
  title?: string;
  /**
   * - 'fulfilled' = the worker delivered a report;
   * - 'rejected'  = the worker DIED (never ran / crashed) — the parent may
   *   recreate it once (death budget);
   * - 'running'   = the blocking wait expired, the child KEEPS working;
   * - 'skipped'   = SA4E-445 fix #7: NOT spawned — the scope is already owned
   *   by another live agent (duplicate prevention).
   */
  status: 'fulfilled' | 'rejected' | 'running' | 'skipped';
  output: string;
  error?: string;
  evidenceIds?: string[];
  /** SA4E-445 D4: task id of the still-running child (status 'running'). */
  taskId?: string;
  /** SA4E-445 D4: what the coordinator must do next. */
  note?: string;
  /** SA4E-445 fix #7: the ownership scope of this run (exclusive while live). */
  scope?: string;
  /** SA4E-445 fix #7: attempt number (1 = first run, 2 = recreate after death). */
  attempt?: number;
  /** SA4E-445 fix #7: the registry run id (queryable through peer_agents). */
  runId?: string;
  /** SA4E-445 fix #7: true when the run is a verifier worker. */
  isVerifier?: boolean;
  /** SA4E-445 Z5: the claim-check pointer of the persisted task brief. */
  taskKbId?: number | null;
}

export interface SpawnParallelResult {
  summary: string;
  results: ParallelWorkerResult[];
}

/**
 * Guard verdict — `commit()` applies the counter updates in the SAME tick as
 * evaluate (I-2). The bus calls commit() only after every later rejection
 * point (queue cap) passed, so rejected sends leave zero state (I-7).
 */
export type GuardVerdict =
  | { pass: true; commit: () => void }
  | { pass: false; error: PeerError };
