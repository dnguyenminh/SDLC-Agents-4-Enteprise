/**
 * drain-backlog.mjs — the bounded, resumable drain of the 468 backlog.
 *
 * SA4E-468 (TDD §8.2-§8.3, §11.4). The drain:
 *   1. verifies the overflow fix is deployed (exit 3 otherwise);
 *   2. dead-letters the TERMINAL rows (`symbol_not_found` …) — never deletes;
 *   3. re-queues the RECOVERABLE rows (bounded, project-scoped, with the
 *      backoff for the transient classes);
 *   4. reports the remaining backlog + the progress of every pass.
 *
 * SAFE BY DEFAULT: the `:plan` alias never writes. The `:apply` alias needs
 * the THREE simultaneous conditions of §8.3 (`KB_BACKLOG_ALLOW_WRITE=1` +
 * `KB_BACKLOG_BACKUP_VERIFIED=1` + `KB_BACKLOG_ALLOW_PROD=1` for prod).
 *
 * SA4E-479: thin wrapper — the bodies live in src/.../console/executors/backlog.
 */
import { CONTEXT_OVERFLOW_ENABLED_WARNING } from '../../src/modules/memory/task-queue/backlog-cli-contract.ts';
import {
  assertOverflowFixDeployed, assertProjectScope, backlogDrainReport, resolveBacklogOptions,
} from '../../src/modules/memory/migrations/console/executors/backlog/backlog-run.ts';
import { drainOutput } from '../../src/modules/memory/migrations/console/executors/backlog/backlog-output.ts';
import { assertTargetBeforeWrite } from './lib/kb-backlog-db.mjs';
import { runBacklogCli } from './lib/kb-backlog-cli.mjs';

const options = resolveBacklogOptions(process.env);

await runBacklogCli({
  argv: process.argv.slice(2),
  env: process.env,
  preConnect: () => {
    assertOverflowFixDeployed();
    if (options.allowContextOverflow) console.error(`[kb-backlog] WARNING: ${CONTEXT_OVERFLOW_ENABLED_WARNING}`);
  },
  body: async (conn, engine, mode) => {
    if (mode === 'APPLY') {
      assertProjectScope(options);
      await assertTargetBeforeWrite(conn.adapter, process.env); // re-read RIGHT BEFORE the write
    }
    const report = await backlogDrainReport(conn.adapter, options, mode === 'APPLY');
    return drainOutput(report, options, engine);
  },
});
