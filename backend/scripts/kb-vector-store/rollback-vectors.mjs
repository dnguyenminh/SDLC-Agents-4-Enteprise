/**
 * rollback-vectors.mjs — the DDL rollback of the KB vector store v2.
 *
 * SA4E-467 (TDD §4.8.4, review B1). The rollback drops the ANN column and
 * the provenance columns; the LEGACY bytea columns are NEVER dropped, so the
 * pre-migration state is fully restorable by re-running the migration.
 *
 * **The DELETE is SCOPED** (B1): it only removes the rows this ticket wrote.
 * Live rows (`live_onnx`) are PRESERVED: when such rows exist the rollback
 * REFUSES (exit ≠ 0, zero write) unless `KB_VECTOR_ROLLBACK_PRESERVE_LIVE=1`.
 * `idx_kv_entry_uidx` is intentionally NOT dropped (D-2).
 *
 * SA4E-479: thin wrapper — the body is `runVectorRollback` in
 * src/.../console/executors/vector/rollback/rollback-run.ts (shared with the admin console).
 */
import { runVectorRollback } from '../../src/modules/memory/migrations/console/executors/vector/rollback/rollback-run.ts';
import { writeEvidence } from './kb-vector-lib.mjs';
import { runVectorCli } from './lib/kb-vector-cli.mjs';

/** Write the rollback artefact (also used for the refusal — the evidence). */
function writeReport(report) {
  writeEvidence(`kb-vector-rollback-${report.mode}.report.json`, `${JSON.stringify(report, null, 2)}\n`);
}

await runVectorCli({
  argv: process.argv.slice(2),
  env: process.env,
  lockHolder: 'run',
  evidence: (_mode, report) => `kb-vector-rollback-${report.mode}.report.json`,
  body: (conn, engine, mode) => runVectorRollback(conn, {
    apply: mode === 'APPLY', engine, env: process.env, onRefusal: writeReport,
  }),
});
