/**
 * SA4E-467 / SA4E-479 — the body of `kb:vector:migrate` (moved out of the module-level
 * process.env code of migrate-vectors.mjs). Options come from an env record; the CLI and the
 * admin console both call `runVectorMigration`.
 */
import { DEFAULT_ACTIVE_MODEL } from '../../../../../vector/provenance.js';
import { envInt } from '../../../../../vector/cli-contract.js';
import { planLegacyMigration } from '../../../../../vector/vector-migration.js';
import type { ExecEnv } from '../../../models/ExecutorContract.js';
import { assertModelSpace, type VectorLogger } from '../model-space.js';
import { RefusalError } from '../vector-errors.js';
import { hasPendingTaskContentHash, markStale, requeueStale } from './migrate-apply.js';
import { applyBackfill } from './migrate-backfill.js';
import { currentChecksum, readLegacyRows, type ClientConn } from './migrate-plan.js';

/** Knobs of one migrate run (resolved from env once). */
export interface MigrateOptions {
  readonly activeModel: string;
  readonly batchSize: number;
  readonly limit: number;
  readonly markStale: boolean;
  readonly requeueStale: boolean;
}

/** Resolve the knobs of the run from an env record. */
export function resolveMigrateOptions(env: ExecEnv): MigrateOptions {
  const e = env as Record<string, string | undefined>;
  return {
    activeModel: e.CODE_INTEL_EMBEDDING_MODEL || DEFAULT_ACTIVE_MODEL,
    batchSize: Math.max(1, envInt(e, 'KB_VECTOR_BATCH_SIZE', 500)),
    limit: envInt(e, 'KB_VECTOR_LIMIT', 0),
    markStale: (e.KB_VECTOR_MARK_STALE ?? '') === '1',
    requeueStale: (e.KB_VECTOR_REQUEUE_STALE ?? '') === '1',
  };
}

/** Classify the legacy rows (shared by PLAN and APPLY). */
function classify(rows: readonly any[], activeModel: string) {
  const byType: Record<string, number> = {};
  for (const row of rows) byType[row.type ?? 'unknown'] = (byType[row.type ?? 'unknown'] ?? 0) + 1;
  const c = planLegacyMigration(rows as never, activeModel);
  const plan = c.rows.map((r: any) => ({
    entryId: r.entryId, bytes: r.bytes, embedding: r.embedding, model: r.model, dimensions: r.dimensions,
    contentHash: r.contentHash, source: r.source, backendKind: r.backendKind, needsReindex: r.needsReindex,
    provenanceSource: r.provenanceSource, provenanceConfidence: r.provenanceConfidence,
  }));
  return { c, byType, plan };
}

/** The initial report (same key order as the historical CLI output). */
function baseReport(apply: boolean, scanned: number, checksumBefore: string, engine: unknown, k: ReturnType<typeof classify>) {
  return {
    mode: apply ? 'apply' : 'dry-run', scanned, migrated: k.c.migrated, skipped: k.c.skipped, mismatch: k.c.mismatch,
    skippedByReason: k.c.skippedByReason, mismatchByReason: k.c.mismatchByReason, byType: k.byType,
    checksumBefore, checksumAfter: checksumBefore, durationMs: 0, measuredAt: new Date().toISOString(), engine,
  } as Record<string, any>;
}

/** M9: the re-enqueue needs pending_tasks.content_hash (migration 009) BEFORE the first write. */
async function assertRequeuePrerequisite(conn: ClientConn): Promise<void> {
  if (await hasPendingTaskContentHash(conn)) return;
  throw new RefusalError('KB_VECTOR_CONTENT_HASH_COLUMN_MISSING',
    'pending_tasks.content_hash is missing — the SA4E-468 migration 009 must land '
    + 'before the re-embed re-enqueue (recipe A needs the content hash of the text)');
}

/** The APPLY leg: backfill, optional stale marking / re-enqueue, checksum after. */
async function applyLeg(conn: ClientConn, o: MigrateOptions, plan: readonly any[], report: Record<string, any>, logger?: VectorLogger) {
  if (o.requeueStale) await assertRequeuePrerequisite(conn);
  const backfill = await applyBackfill(conn, plan, o.batchSize, { activeModel: o.activeModel, logger });
  report.modelSpace = { corpusModels: backfill.corpusModels, targetModel: backfill.activeModel };
  report.annIndex = backfill.annIndex;
  if (o.markStale) report.markedStale = await markStale(conn, o.activeModel);
  if (o.requeueStale) {
    const recheck = await assertModelSpace(conn.client, o.activeModel, logger);
    report.modelSpace = { corpusModels: recheck.corpusModels, targetModel: recheck.activeModel };
    report.requeued = await requeueStale(conn, o.limit);
  }
  report.checksumAfter = await currentChecksum(conn);
}

/** Run the migration body; PLAN never writes. */
export async function runVectorMigration(conn: ClientConn, input: { apply: boolean; engine: unknown; options: MigrateOptions; logger?: VectorLogger }) {
  const started = Date.now();
  const checksumBefore = await currentChecksum(conn);
  const rows = await readLegacyRows(conn, input.options.limit);
  const k = classify(rows, input.options.activeModel);
  const report = baseReport(input.apply, rows.length, checksumBefore, input.engine, k);
  if (input.apply) await applyLeg(conn, input.options, k.plan, report, input.logger);
  report.durationMs = Date.now() - started;
  return report;
}
