/**
 * migrate-vectors.mjs — the legacy bytea → pgvector backfill — SA4E-467.
 *
 * TDD §4.5 (conversion), §4.6 (provenance), §4.8 (the CLI contract).
 *
 *   PLAN  (default) — SELECT + decode + classify + report. ZERO writes.
 *   APPLY           — the DDL (008) + the UPSERT in batches of 500.
 *
 * The three simultaneous conditions of §4.8.2.1 are required for APPLY:
 * the target allow-list, `KB_VECTOR_ALLOW_WRITE=1` and
 * `KB_VECTOR_BACKUP_VERIFIED=1`. A missing condition ⇒ exit 2, one reason
 * line, ZERO writes.
 *
 * SA4E-479: thin wrapper — the body is `runVectorMigration` in
 * src/.../console/executors/vector/migrate/migrate-run.ts (shared with the admin console).
 */
import pino from 'pino';
import { checkSubModeExclusion } from '../../src/modules/memory/vector/cli-contract.ts';
import {
  resolveMigrateOptions, runVectorMigration,
} from '../../src/modules/memory/migrations/console/executors/vector/migrate/migrate-run.ts';
import { RefusalError } from './kb-vector-lib.mjs';
import { runVectorCli } from './lib/kb-vector-cli.mjs';

const logger = pino({ name: 'kb-vector-migrate' });

await runVectorCli({
  argv: process.argv.slice(2),
  env: process.env,
  lockHolder: 'migration',
  // R-1 / R-2 are mutually exclusive — refused BEFORE the first query.
  precheck: (env) => {
    const exclusion = checkSubModeExclusion(env);
    return exclusion.ok ? null : new RefusalError(exclusion.code, exclusion.reason);
  },
  evidence: (mode) => `kb-vector-migrate-${mode.toLowerCase()}.report.json`,
  body: (conn, engine, mode) => runVectorMigration(conn, {
    apply: mode === 'APPLY', engine, options: resolveMigrateOptions(process.env), logger,
  }),
});
