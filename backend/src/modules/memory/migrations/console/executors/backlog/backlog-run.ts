/**
 * SA4E-468 / SA4E-479 — the bodies of `kb:backlog:drain|requeue|hash` (moved out of the
 * module-level process.env code of scripts/kb-backlog/*.mjs). Options come from an env record;
 * the CLI and the admin console share these functions. Writes need a project scope (D-SEC-02).
 */
import type { DatabaseAdapter } from '../../../../../../database/adapters/DatabaseAdapter.js';
import { isOverflowFixDeployed, TOKEN_ESTIMATOR_VERSION } from '../../../../../../engine/enrichment/token-estimator.js';
import {
  BACKLOG_ERROR_CODES, backlogAllowContextOverflow, backlogEnvInt, backlogProject, backlogTaskTypes,
  REQUIRED_TOKEN_ESTIMATOR_VERSION,
} from '../../../../task-queue/backlog-cli-contract.js';
import { BACKLOG_TASK_TYPES, planBacklogDrain, runBacklogDrain } from '../../../../task-queue/backlog-drain.js';
import { planBacklogHash, runBacklogHash } from '../../../../task-queue/backlog-hash-runner.js';
import type { ExecEnv } from '../../models/ExecutorContract.js';
import { BacklogRefusal, FixNotDeployedError } from './backlog-errors.js';

/** Knobs of one backlog run. */
export interface BacklogOptions {
  readonly projectScope: string;
  readonly limit: number;
  readonly batchSize: number;
  readonly concurrency: number;
  readonly taskTypes: string[];
  readonly allowContextOverflow: boolean;
}

/** Resolve the knobs; `defaultLimit` differs per command (drain/requeue 500, hash 10). */
export function resolveBacklogOptions(env: ExecEnv, defaultLimit = 500): BacklogOptions {
  const e = env as Record<string, string | undefined>;
  const types = backlogTaskTypes(e);
  return {
    projectScope: backlogProject(e),
    limit: backlogEnvInt(e, 'KB_BACKLOG_LIMIT', defaultLimit),
    batchSize: backlogEnvInt(e, 'KB_BACKLOG_BATCH_SIZE', 500),
    concurrency: backlogEnvInt(e, 'KB_BACKLOG_CONCURRENCY', 2),
    taskTypes: types.length > 0 ? types : [...BACKLOG_TASK_TYPES],
    allowContextOverflow: backlogAllowContextOverflow(e), // R1: OFF unless '1'
  };
}

/** The overflow fix MUST be deployed before context_overflow rows are re-queued (exit 3). */
export function assertOverflowFixDeployed(): void {
  if (isOverflowFixDeployed(TOKEN_ESTIMATOR_VERSION) && TOKEN_ESTIMATOR_VERSION === REQUIRED_TOKEN_ESTIMATOR_VERSION) return;
  throw new FixNotDeployedError('the conservative token estimator (3.0 chars/token) is not deployed in this build');
}

/** Every mutation is project-scoped. @throws BacklogRefusal MISSING_PROJECT */
export function assertProjectScope(o: BacklogOptions, reason = 'the project scope is required for every mutation: set KB_BACKLOG_PROJECT'): void {
  if (!o.projectScope) throw new BacklogRefusal(BACKLOG_ERROR_CODES.MISSING_PROJECT, reason);
}

/** The drain options of backlog-drain.ts. */
function drainOptions(o: BacklogOptions) {
  return {
    projectScope: o.projectScope, limit: o.limit, batchSize: o.batchSize,
    taskTypes: o.taskTypes, allowContextOverflow: o.allowContextOverflow,
  };
}

/** Run (APPLY) or plan the drain; returns the raw drain report. */
export function backlogDrainReport(db: DatabaseAdapter, o: BacklogOptions, apply: boolean) {
  return apply ? runBacklogDrain(db, drainOptions(o)) : planBacklogDrain(db, drainOptions(o));
}

/** Run (APPLY) or plan the hash pass (R7, project-scoped; the probe always rolls back). */
export function backlogHashReport(db: DatabaseAdapter, o: BacklogOptions, apply: boolean, probe: boolean) {
  const options = { projectScope: o.projectScope, limit: o.limit, taskTypes: o.taskTypes };
  return apply ? runBacklogHash(db, options, probe) : planBacklogHash(db, options, probe);
}
