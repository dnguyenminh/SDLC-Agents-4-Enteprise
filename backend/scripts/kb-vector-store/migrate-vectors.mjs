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
 */
import { planLegacyMigration } from '../../src/modules/memory/vector/vector-migration.ts';
import { DEFAULT_ACTIVE_MODEL } from '../../src/modules/memory/vector/provenance.ts';
import { checkSubModeExclusion, envInt } from '../../src/modules/memory/vector/cli-contract.ts';
import pino from 'pino';
import {
  connect,
  preflight,
  printHeader,
  refuse,
  RefusalError,
  releaseAdvisoryLock,
  resolveScriptMode,
  takeAdvisoryLock,
  writeEvidence,
} from './kb-vector-lib.mjs';
import { currentChecksum, readLegacyRows } from './lib/migrate/migrate-plan.mjs';
import {
  hasPendingTaskContentHash,
  markStale,
  requeueStale,
} from './lib/migrate/migrate-apply.mjs';
import { applyBackfill } from './lib/migrate/migrate-backfill.mjs';
import { assertModelSpace } from './lib/guard/model-space.mjs';

const argv = process.argv.slice(2);
const env = process.env;
const ACTIVE_MODEL = env.CODE_INTEL_EMBEDDING_MODEL || DEFAULT_ACTIVE_MODEL;
const BATCH_SIZE = Math.max(1, envInt(env, 'KB_VECTOR_BATCH_SIZE', 500));
const LIMIT = envInt(env, 'KB_VECTOR_LIMIT', 0);
const MARK_STALE = (env.KB_VECTOR_MARK_STALE ?? '') === '1';
const REQUEUE_STALE = (env.KB_VECTOR_REQUEUE_STALE ?? '') === '1';
const logger = pino({ name: 'kb-vector-migrate' });

// The mode is resolved BEFORE the first query; a conflict refuses the run.
let mode = 'PLAN';
let refusal = null;
try {
  const resolution = resolveScriptMode(argv, env);
  mode = resolution.mode;
  const exclusion = checkSubModeExclusion(env);
  if (!exclusion.ok) {
    refusal = new RefusalError(exclusion.code, exclusion.reason);
  }
} catch (err) {
  refusal = err;
}
printHeader(argv, env, mode);
if (refusal) refuse(refusal);

const started = Date.now();
let conn = null;
let lockTaken = false;
try {
  conn = await connect(env);
  const engine = await preflight(conn, env, { requireWrite: mode === 'APPLY' });
  if (mode === 'APPLY') {
    lockTaken = await takeAdvisoryLock(conn.client);
    if (!lockTaken) {
      throw new RefusalError('KB_VECTOR_MIGRATION_ALREADY_RUNNING',
        'another kb-vector migration holds the advisory lock');
    }
  }

  const report = await runMigration(conn, engine);
  console.log(JSON.stringify(report, null, 2));
  writeEvidence(`kb-vector-migrate-${mode.toLowerCase()}.report.json`,
    `${JSON.stringify(report, null, 2)}\n`);
} catch (err) {
  refuse(err);
} finally {
  if (conn) {
    try { if (lockTaken) await releaseAdvisoryLock(conn.client); } catch (e) { console.error('[cleanup] releaseAdvisoryLock failed: ' + (e?.message ?? e)); }
    await conn.client.end().catch((e) => console.error('[cleanup] ' + (e?.message ?? e)));
  }
}

/** The migration body — the PLAN and the APPLY share the classification. */
async function runMigration(conn, engine) {
  const checksumBefore = await currentChecksum(conn);
  const rows = await readLegacyRows(conn, LIMIT);
  const scanned = rows.length;

  const report = {
    mode: mode === 'APPLY' ? 'apply' : 'dry-run',
    scanned,
    migrated: 0,
    skipped: 0,
    mismatch: 0,
    skippedByReason: {},
    mismatchByReason: {},
    byType: {},
    checksumBefore,
    checksumAfter: checksumBefore,
    durationMs: 0,
    measuredAt: new Date().toISOString(),
    engine,
  };

  const plan = [];
  const classification = planLegacyMigration(rows, ACTIVE_MODEL);
  for (const row of rows) {
    report.byType[row.type ?? 'unknown'] = (report.byType[row.type ?? 'unknown'] ?? 0) + 1;
  }
  report.migrated = classification.migrated;
  report.skipped = classification.skipped;
  report.mismatch = classification.mismatch;
  report.skippedByReason = classification.skippedByReason;
  report.mismatchByReason = classification.mismatchByReason;
  for (const row of classification.rows) {
    plan.push({
      entryId: row.entryId,
      bytes: row.bytes,
      embedding: row.embedding,
      model: row.model,
      dimensions: row.dimensions,
      contentHash: row.contentHash,
      source: row.source,
      backendKind: row.backendKind,
      needsReindex: row.needsReindex,
      provenanceSource: row.provenanceSource,
      provenanceConfidence: row.provenanceConfidence,
    });
  }

  if (mode === 'APPLY') {
    // M9 — the `content_hash` column of `pending_tasks` belongs to SA4E-468
    // (migration 009). The re-enqueue MUST carry it ⇒ the column is checked
    // BEFORE the first write (the run aborts with ZERO writes when absent).
    if (REQUEUE_STALE) {
      const hasColumn = await hasPendingTaskContentHash(conn);
      if (!hasColumn) {
        throw new RefusalError(
          'KB_VECTOR_CONTENT_HASH_COLUMN_MISSING',
          'pending_tasks.content_hash is missing — the SA4E-468 migration 009 must land '
          + 'before the re-embed re-enqueue (recipe A needs the content hash of the text)',
        );
      }
    }
    // G-2 (a) — the RE-A-2 guard runs BEFORE the first write of the backfill:
    // the DDL → the guard → the batch writer (a mismatch aborts with ZERO
    // rows written — the guard is NEVER evaluated lazily per row).
    // M12 / T+3-4 — the backfill closes with the index rebuild + the ANALYZE
    // (the operator never needs a manual `psql`).
    const backfill = await applyBackfill(conn, plan, BATCH_SIZE, {
      activeModel: ACTIVE_MODEL,
      logger,
    });
    report.modelSpace = {
      corpusModels: backfill.corpusModels,
      targetModel: backfill.activeModel,
    };
    report.annIndex = backfill.annIndex;
    if (MARK_STALE) report.markedStale = await markStale(conn, ACTIVE_MODEL);
    if (REQUEUE_STALE) {
      // B2 (RE-A-2) — the re-enqueue feeds the drain, which writes embeddings
      // ⇒ the model-space guard is re-checked BEFORE the tasks are created.
      const recheck = await assertModelSpace(conn.client, ACTIVE_MODEL, logger);
      report.modelSpace = { corpusModels: recheck.corpusModels, targetModel: recheck.activeModel };
      report.requeued = await requeueStale(conn, LIMIT);
    }
    report.checksumAfter = await currentChecksum(conn);
  }
  report.durationMs = Date.now() - started;
  return report;
}
