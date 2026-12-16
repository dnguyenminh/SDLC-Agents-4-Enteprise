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
import { DEFAULT_ACTIVE_MODEL, HASH_BACKEND_MODEL } from '../../src/modules/memory/vector/provenance.ts';
import { checkSubModeExclusion, envInt } from '../../src/modules/memory/vector/cli-contract.ts';
import {
  checksumOf,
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

const argv = process.argv.slice(2);
const env = process.env;
const ACTIVE_MODEL = env.CODE_INTEL_EMBEDDING_MODEL || DEFAULT_ACTIVE_MODEL;
const BATCH_SIZE = Math.max(1, envInt(env, 'KB_VECTOR_BATCH_SIZE', 500));
const LIMIT = envInt(env, 'KB_VECTOR_LIMIT', 0);
const MARK_STALE = (env.KB_VECTOR_MARK_STALE ?? '') === '1';
const REQUEUE_STALE = (env.KB_VECTOR_REQUEUE_STALE ?? '') === '1';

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
    try { if (lockTaken) await releaseAdvisoryLock(conn.client); } catch { /* ignore */ }
    await conn.client.end().catch(() => undefined);
  }
}

/** The migration body — the PLAN and the APPLY share the classification. */
async function runMigration(conn, engine) {
  const checksumBefore = await currentChecksum(conn);
  const rows = await readLegacyRows(conn);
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
    await applyDdl(conn);
    await applyRows(conn, plan);
    if (MARK_STALE) report.markedStale = await markStale(conn);
    if (REQUEUE_STALE) report.requeued = await requeueStale(conn);
    report.checksumAfter = await currentChecksum(conn);
  }
  report.durationMs = Date.now() - started;
  return report;
}

/** Read the legacy vectors from `knowledge_entries` (the source of truth). */
async function readLegacyRows(conn) {
  const limitSql = LIMIT > 0 ? ' LIMIT $1' : '';
  const params = LIMIT > 0 ? [LIMIT] : [];
  const res = await conn.client.query(
    `SELECT id, source, type, summary, content, vector
       FROM knowledge_entries
      WHERE vector IS NOT NULL
      ORDER BY id${limitSql}`,
    params,
  );
  return res.rows;
}

/** The checksum over `(entry_id, content_hash, model, dimensions, …)`. */
async function currentChecksum(conn) {
  const columns = await vectorStoreColumns(conn);
  const wanted = ['entry_id', 'content_hash', 'model', 'dimensions', 'backend_kind', 'needs_reindex']
    .filter((col) => columns.has(col));
  const res = await conn.client.query(
    `SELECT ${wanted.join(', ')} FROM knowledge_vectors ORDER BY entry_id`,
  );
  return checksumOf(res.rows.map((r) => wanted.map((col) => `${col}=${r[col] ?? ''}`).join('|')));
}

/** The columns that actually exist on `knowledge_vectors` (the schema evolves). */
async function vectorStoreColumns(conn) {
  const res = await conn.client.query(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'knowledge_vectors'`,
  );
  return new Set(res.rows.map((r) => r.column_name));
}

/** The 008 DDL (idempotent) — the schema the UPSERT needs. */
async function applyDdl(conn) {
  await conn.client.query('CREATE EXTENSION IF NOT EXISTS vector');
  await conn.client.query(
    'ALTER TABLE knowledge_vectors ADD COLUMN IF NOT EXISTS embedding vector(384)');
  await conn.client.query(
    `ALTER TABLE knowledge_vectors
       ADD COLUMN IF NOT EXISTS content_hash          TEXT NOT NULL DEFAULT '',
       ADD COLUMN IF NOT EXISTS source                TEXT,
       ADD COLUMN IF NOT EXISTS backend_kind          TEXT NOT NULL DEFAULT 'onnx',
       ADD COLUMN IF NOT EXISTS needs_reindex         BOOLEAN NOT NULL DEFAULT FALSE,
       ADD COLUMN IF NOT EXISTS provenance_source     TEXT,
       ADD COLUMN IF NOT EXISTS provenance_confidence TEXT,
       ADD COLUMN IF NOT EXISTS embedded_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()`);
  await conn.client.query(
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_kv_entry_uidx ON knowledge_vectors(entry_id)');
  await conn.client.query(
    `CREATE INDEX IF NOT EXISTS idx_kv_embedding_hnsw
       ON knowledge_vectors USING hnsw (embedding vector_cosine_ops)
       WITH (m = 16, ef_construction = 64)`);
  await conn.client.query(
    `CREATE INDEX IF NOT EXISTS idx_kv_needs_reindex ON knowledge_vectors(needs_reindex)
       WHERE needs_reindex`);
  await conn.client.query('CREATE INDEX IF NOT EXISTS idx_kv_model ON knowledge_vectors(model)');
  await conn.client.query('ANALYZE knowledge_vectors');
}

/** The UPSERT — one batch per transaction. */
async function applyRows(conn, plan) {
  const sql = `INSERT INTO knowledge_vectors
    (entry_id, vector, embedding, model, dimensions, content_hash, source,
     backend_kind, needs_reindex, provenance_source, provenance_confidence, embedded_at)
    VALUES ($1, $2, $3::vector, $4, $5, $6, $7, $8, $9, $10, $11, NOW())
    ON CONFLICT (entry_id) DO UPDATE SET
      vector = EXCLUDED.vector, embedding = EXCLUDED.embedding, model = EXCLUDED.model,
      dimensions = EXCLUDED.dimensions, content_hash = EXCLUDED.content_hash,
      source = EXCLUDED.source, backend_kind = EXCLUDED.backend_kind,
      needs_reindex = EXCLUDED.needs_reindex, provenance_source = EXCLUDED.provenance_source,
      provenance_confidence = EXCLUDED.provenance_confidence, embedded_at = EXCLUDED.embedded_at`;
  for (let i = 0; i < plan.length; i += BATCH_SIZE) {
    const batch = plan.slice(i, i + BATCH_SIZE);
    await conn.client.query('BEGIN');
    try {
      for (const row of batch) {
        await conn.client.query(sql, [
          row.entryId, row.bytes, row.embedding, row.model, row.dimensions,
          row.contentHash, row.source, row.backendKind, row.needsReindex,
          row.provenanceSource, row.provenanceConfidence,
        ]);
      }
      await conn.client.query('COMMIT');
    } catch (err) {
      await conn.client.query('ROLLBACK');
      throw err;
    }
  }
}

/** R-1 — mark every row whose backend / model differs from the active ones. */
async function markStale(conn) {
  const res = await conn.client.query(
    `UPDATE knowledge_vectors
        SET needs_reindex = TRUE, backend_kind = 'hash', model = $1
      WHERE backend_kind <> 'onnx' OR model <> $2`,
    [HASH_BACKEND_MODEL, ACTIVE_MODEL],
  );
  return res.rowCount;
}

/** R-2 — re-enqueue a `VECTOR_EMBEDDING` task per stale row (dedupe on open tasks). */
async function requeueStale(conn) {
  const res = await conn.client.query(
    `INSERT INTO pending_tasks (task_type, entry_id, status, payload, retry_count, max_retries, priority)
     SELECT 'VECTOR_EMBEDDING', v.entry_id, 'PENDING',
            json_build_object('entry_id', v.entry_id, 'text',
              left(concat_ws(' ', e.summary, e.content), 4000))::text,
            0, 3, 0
       FROM knowledge_vectors v
       JOIN knowledge_entries e ON e.id = v.entry_id
      WHERE v.needs_reindex = TRUE
        AND NOT EXISTS (
          SELECT 1 FROM pending_tasks t
           WHERE t.task_type = 'VECTOR_EMBEDDING'
             AND t.entry_id = v.entry_id
             AND t.status IN ('PENDING', 'PROCESSING'))
      ${LIMIT > 0 ? 'LIMIT $1' : ''}`,
    LIMIT > 0 ? [LIMIT] : [],
  );
  return res.rowCount;
}
