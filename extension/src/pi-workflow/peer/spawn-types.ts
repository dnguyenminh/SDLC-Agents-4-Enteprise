/**
 * SA4E-445 — the shared worker parameters of the spawn paths.
 *
 * The BLOCKING spawn (spawn-parallel.ts) and the ASYNC spawn
 * (spawn-async-types.ts) accept the SAME worker fields — one type, one place.
 * Split out of tab-tools.ts so both paths share it without a circular import.
 */
import type { ModelCapability } from './model-capability-router.js';

/** The parameters of ONE spawned worker (blocking and async paths). */
export interface SpawnWorkerSpec {
  role?: string;
  task?: string;
  title?: string;
  headless?: boolean;
  timeoutMs?: number;
  model?: string;
  requiredCapability?: ModelCapability;
  skipPersona?: boolean;
  isVerifier?: boolean;
  readOnly?: boolean;
  round?: number;
  /** SA4E-445 fix #7: the ownership scope (at most ONE live owner). */
  scope?: string;
  /** SA4E-445 fix #7: 1 = first run, 2 = recreate after a death. */
  attempt?: number;
}

/** The NORMALIZED fields of ONE worker (trimmed, defaults applied). */
export interface NormalizedWorker {
  role: string;
  task: string;
  title: string;
  headless: boolean;
  timeoutMs?: number;
}
