/**
 * requeue-backlog.mjs — the bounded re-queue of the recoverable 468 backlog rows.
 *
 * SA4E-468 (TDD §8.2-§8.3). Same pipeline as the drain (overflow fix check,
 * project-scoped mutation, target re-read before the write) with the compact
 * re-queue report. SAFE BY DEFAULT: the `:plan` alias never writes.
 *
 * SA4E-479: thin wrapper — the bodies live in src/.../console/executors/backlog.
 */
import { CONTEXT_OVERFLOW_ENABLED_WARNING } from '../../src/modules/memory/task-queue/backlog-cli-contract.ts';
import {
  assertOverflowFixDeployed, assertProjectScope, backlogDrainReport, resolveBacklogOptions,
} from '../../src/modules/memory/migrations/console/executors/backlog/backlog-run.ts';
import { requeueOutput } from '../../src/modules/memory/migrations/console/executors/backlog/backlog-output.ts';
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
      await assertTargetBeforeWrite(conn.adapter, process.env);
    }
    const report = await backlogDrainReport(conn.adapter, options, mode === 'APPLY');
    return requeueOutput(report, options, engine);
  },
});
