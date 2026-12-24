/**
 * hash-backlog.mjs — the R7 batch: resolve duplicate-live → backfill the hash.
 *
 * SA4E-468 (TDD §7.4, §11.4.3). The R7 batch makes the partial unique index
 * `idx_pending_tasks_dedupe` EFFECTIVE: today every live row carries
 * `content_hash = ''` ⇒ the index protects nothing (D14).
 *
 * The order is MANDATORY: (1) resolve the duplicate-live groups → (2) backfill
 * `content_hash` → (3) the index becomes effective.
 *
 * SAFE BY DEFAULT:
 *   - the PLAN is READ-ONLY (only SELECT) — the probe is the ONE exception and
 *     it is OPT-IN (`KB_BACKLOG_HASH_PROBE=1`) and ALWAYS rolled back;
 *   - the APPLY needs the THREE simultaneous conditions of §8.3
 *     (`KB_BACKLOG_ALLOW_WRITE=1` + `KB_BACKLOG_BACKUP_VERIFIED=1` + the
 *     target allow-list) AND the project scope.
 */
import {
  BACKLOG_ERROR_CODES,
  backlogEnvInt,
  backlogProject,
  backlogTaskTypes,
  checkBacklogWriteGuards,
  resolveBacklogMode,
} from '../../src/modules/memory/task-queue/backlog-cli-contract.ts';
import {
  BACKLOG_TASK_TYPES,
} from '../../src/modules/memory/task-queue/backlog-drain.ts';
import {
  planBacklogHash,
  runBacklogHash,
} from '../../src/modules/memory/task-queue/backlog-hash-runner.ts';
import {
  assertTargetBeforeWrite,
  connect,
  preflight,
} from './lib/kb-backlog-db.mjs';
import {
  printHeader,
  refuse,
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

// The bound of ONE pass — the number of duplicate GROUPS resolved (default 10).
const LIMIT = backlogEnvInt(env, 'KB_BACKLOG_LIMIT', 10);
const PROJECT = backlogProject(env);
const TASK_TYPES = backlogTaskTypes(env).length > 0 ? backlogTaskTypes(env) : [...BACKLOG_TASK_TYPES];
// The probe is OPT-IN: it writes inside a transaction and ALWAYS rolls back.
const PROBE = (env.KB_BACKLOG_HASH_PROBE ?? '').trim() === '1';

let conn = null;
try {
  // The project scope is REQUIRED for the PLAN as well: the mutation is
  // project-scoped (D-SEC-02) and a plan without a scope cannot answer
  // "how many groups will be resolved in the scope".
  if (!PROJECT) {
    throw new RefusalError(BACKLOG_ERROR_CODES.MISSING_PROJECT,
      'the project scope is required: the R7 batch is project-scoped (D-SEC-02) — set KB_BACKLOG_PROJECT');
  }
  // The write guard + the backup guard are checked BEFORE the connection:
  // an APPLY that misses a guard must NOT even reach the database (TDD §8.3).
  if (mode === 'APPLY') {
    const guard = checkBacklogWriteGuards(env);
    if (!guard.ok) throw new RefusalError(guard.code, guard.reason);
  }
  conn = await connect(env);
  const engine = await preflight(conn, env, { requireWrite: mode === 'APPLY' });
  const options = {
    projectScope: PROJECT,
    limit: LIMIT,
    taskTypes: TASK_TYPES,
  };
  let report;
  if (mode === 'APPLY') {
    // The target guard is re-read RIGHT BEFORE the write.
    await assertTargetBeforeWrite(conn.adapter, env);
    report = await runBacklogHash(conn.adapter, options, PROBE);
  } else {
    report = await planBacklogHash(conn.adapter, options, PROBE);
  }
  console.log(JSON.stringify({
    ...report,
    limit: LIMIT,
    limitUnit: 'duplicate groups resolved per pass',
    probeEnabled: PROBE,
    engine,
  }, null, 2));
} catch (err) {
  refuse(err);
} finally {
  if (conn?.adapter) await conn.adapter.disconnect().catch((e) => console.error('[cleanup] ' + (e?.message ?? e)));
}
