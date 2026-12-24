/**
 * requeue-backlog.mjs — the bounded, class-aware re-queue of the FAILED rows.
 *
 * SA4E-468 (TDD §6.5, §8.3, §11.4) + the fix batch after the UAT pilot:
 *   1. classifies every FAILED row with the SHARED pure function
 *      `decideDeadLetter` (the source of truth is the raw `error` text);
 *   2. DEAD-LETTERS the terminal rows (`symbol_not_found`, `auth`, `budget`,
 *      `invalid_*`) — the row is RETAINED, never deleted;
 *   3. re-queues the transient rows WITH the backoff (`next_attempt_at`) and
 *      SKIPS a row whose `(entry_id, task_type)` already has a LIVE row;
 *   4. re-queues the `context_overflow` rows ONLY when the operator sets
 *      `KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW=1` (R1 — the knob is OFF by
 *      default: the conservative estimator must be DEPLOYED in the running
 *      backend first, and the CLI cannot prove that).
 *
 * SAFE BY DEFAULT: the `:plan` alias never writes.
 */
import {
  BACKLOG_ERROR_CODES,
  CONTEXT_OVERFLOW_ENABLED_WARNING,
  CONTEXT_OVERFLOW_SKIPPED_REASON,
  REQUIRED_TOKEN_ESTIMATOR_VERSION,
  backlogAllowContextOverflow,
  backlogEnvInt,
  backlogProject,
  backlogTaskTypes,
  resolveBacklogMode,
} from '../../src/modules/memory/task-queue/backlog-cli-contract.ts';
import {
  BACKLOG_TASK_TYPES,
  planBacklogDrain,
  runBacklogDrain,
} from '../../src/modules/memory/task-queue/backlog-drain.ts';
import {
  TOKEN_ESTIMATOR_VERSION,
  isOverflowFixDeployed,
} from '../../src/engine/enrichment/token-estimator.ts';
import {
  assertTargetBeforeWrite,
  connect,
  preflight,
} from './lib/kb-backlog-db.mjs';
import {
  printHeader,
  refuse,
  refuseFixNotDeployed,
  RefusalError,
} from './lib/kb-backlog-errors.mjs';

const argv = process.argv.slice(2);
const env = process.env;

let mode = 'PLAN';
let refusal = null;
try {
  const resolution = resolveBacklogMode(argv, env);
  // A mode conflict is REFUSED (exit 2, ZERO writes) — never silently resolved.
  if (resolution.conflict) {
    throw new RefusalError(BACKLOG_ERROR_CODES.MODE_CONFLICT, resolution.reason ?? 'mode conflict');
  }
  mode = resolution.mode;
} catch (err) {
  refusal = err;
}
printHeader(argv, env, mode);
if (refusal) refuse(refusal);

const LIMIT = backlogEnvInt(env, 'KB_BACKLOG_LIMIT', 500);
const BATCH_SIZE = backlogEnvInt(env, 'KB_BACKLOG_BATCH_SIZE', 500);
const PROJECT = backlogProject(env);
const TASK_TYPES = backlogTaskTypes(env).length > 0 ? backlogTaskTypes(env) : [...BACKLOG_TASK_TYPES];
// R1 — the knob is OFF by default; only '1' opens the context_overflow gate.
const ALLOW_CONTEXT_OVERFLOW = backlogAllowContextOverflow(env);

let conn = null;
try {
  if (!isOverflowFixDeployed(TOKEN_ESTIMATOR_VERSION)
    || TOKEN_ESTIMATOR_VERSION !== REQUIRED_TOKEN_ESTIMATOR_VERSION) {
    refuseFixNotDeployed('the conservative token estimator (3.0 chars/token) is not deployed in this build');
  }
  if (ALLOW_CONTEXT_OVERFLOW) {
    console.error(`[kb-backlog] WARNING: ${CONTEXT_OVERFLOW_ENABLED_WARNING}`);
  }
  conn = await connect(env);
  const engine = await preflight(conn, env, { requireWrite: mode === 'APPLY' });
  if (mode === 'APPLY' && !PROJECT) {
    throw new RefusalError(BACKLOG_ERROR_CODES.MISSING_PROJECT,
      'the project scope is required for every mutation: set KB_BACKLOG_PROJECT');
  }
  const options = {
    projectScope: PROJECT,
    limit: LIMIT,
    batchSize: BATCH_SIZE,
    taskTypes: TASK_TYPES,
    allowContextOverflow: ALLOW_CONTEXT_OVERFLOW,
  };
  let report;
  if (mode === 'APPLY') {
    await assertTargetBeforeWrite(conn.adapter, env);
    report = await runBacklogDrain(conn.adapter, options);
  } else {
    report = await planBacklogDrain(conn.adapter, options);
  }
  console.log(JSON.stringify({
    requeued: report.requeued,
    deadLettered: report.deadLettered,
    skippedTerminal: report.skippedTerminal,
    skippedContextOverflow: report.skippedContextOverflow,
    skippedDuplicateLive: report.skippedDuplicateLive,
    skippedUnhashable: report.skippedUnhashable,
    candidates: report.candidates,
    allowContextOverflow: report.allowContextOverflow,
    contextOverflowPolicy: ALLOW_CONTEXT_OVERFLOW
      ? 'the context_overflow rows are INCLUDED (the operator acknowledged the knob)'
      : CONTEXT_OVERFLOW_SKIPPED_REASON,
    failedByClass: report.failedByClass,
    duplicateLiveTasks: report.duplicateLiveTasks,
    liveRowsWithoutHash: report.liveRowsWithoutHash,
    measuredAt: report.measuredAt,
    engine,
  }, null, 2));
} catch (err) {
  refuse(err);
} finally {
  if (conn?.adapter) await conn.adapter.disconnect().catch((e) => console.error('[cleanup] ' + (e?.message ?? e)));
}
