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
 *
 * SA4E-479: thin wrapper — the bodies live in src/.../console/executors/backlog.
 */
import { checkBacklogWriteGuards } from '../../src/modules/memory/task-queue/backlog-cli-contract.ts';
import {
  assertProjectScope, backlogHashReport, resolveBacklogOptions,
} from '../../src/modules/memory/migrations/console/executors/backlog/backlog-run.ts';
import { hashOutput } from '../../src/modules/memory/migrations/console/executors/backlog/backlog-output.ts';
import { assertTargetBeforeWrite } from './lib/kb-backlog-db.mjs';
import { runBacklogCli } from './lib/kb-backlog-cli.mjs';
import { RefusalError } from './lib/kb-backlog-errors.mjs';

// The bound of ONE pass — the number of duplicate GROUPS resolved (default 10).
const options = resolveBacklogOptions(process.env, 10);
const PROBE = (process.env.KB_BACKLOG_HASH_PROBE ?? '').trim() === '1';

await runBacklogCli({
  argv: process.argv.slice(2),
  env: process.env,
  preConnect: (mode) => {
    // The project scope is REQUIRED for the PLAN as well (D-SEC-02).
    assertProjectScope(options, 'the project scope is required: the R7 batch is project-scoped (D-SEC-02) — set KB_BACKLOG_PROJECT');
    // An APPLY that misses a guard must NOT even reach the database (TDD §8.3).
    if (mode !== 'APPLY') return;
    const guard = checkBacklogWriteGuards(process.env);
    if (!guard.ok) throw new RefusalError(guard.code, guard.reason);
  },
  body: async (conn, engine, mode) => {
    if (mode === 'APPLY') await assertTargetBeforeWrite(conn.adapter, process.env);
    const report = await backlogHashReport(conn.adapter, options, mode === 'APPLY', PROBE);
    return hashOutput(report, options, PROBE, engine);
  },
});
