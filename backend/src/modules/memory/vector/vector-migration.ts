/**
 * The legacy bytea → pgvector migration plan — SA4E-467 (TDD §4.5, §4.6).
 *
 * The plan is PURE: the legacy rows are decoded, classified and formatted in
 * the application layer (PostgreSQL cannot convert a bytea of float32 into a
 * `vector`), and the result is a deterministic list of UPSERT payloads.
 *
 * The PLAN and the APPLY share this ONE implementation ⇒ a dry-run report and
 * the applied rows can never disagree.
 */

import { decodeFloat32Vector, toPgVectorLiteral } from './bytea-to-vector.js';
import {
  buildEmbeddingText,
  classifyLegacyVector,
  contentHash,
  HASH_BACKEND_MODEL,
  skipRowIdentity,
} from './provenance.js';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import type {
  VectorBackendKind,
  VectorProvenanceConfidence,
  VectorProvenanceSource,
} from './models.js';

/** One legacy row of `knowledge_entries` (the source of truth). */
export interface LegacyVectorRow {
  id: number;
  source?: string | null;
  type?: string | null;
  summary?: string | null;
  content?: string | null;
  vector: Buffer;
}

/** One UPSERT payload of the migration. */
export interface MigrationPlanRow {
  entryId: number;
  bytes: Buffer;
  embedding: string | null;
  model: string | null;
  dimensions: number;
  contentHash: string;
  source: string | null;
  backendKind: VectorBackendKind;
  needsReindex: boolean;
  provenanceSource: VectorProvenanceSource;
  provenanceConfidence: VectorProvenanceConfidence;
}

/** The plan + its counters (the report shape of §4.8.2.2). */
export interface MigrationPlan {
  scanned: number;
  migrated: number;
  skipped: number;
  mismatch: number;
  skippedByReason: Record<string, number>;
  mismatchByReason: Record<string, number>;
  byType: Record<string, number>;
  rows: MigrationPlanRow[];
}

/** The expected dimensionality of the store. */
const DIMENSIONS = 384;

/**
 * Build the migration plan of the given legacy rows.
 *
 * The verdict (TDD §4.6.2):
 *   - a negative component present  → the ONNX space (migratable)
 *   - no negative component at all   → the hash pseudo space (quarantined)
 *   - an undecodable / out-of-range  → skipped with a concrete reason
 *
 * A skipped row is STILL written — it keeps its bytes, its provenance is
 * recorded and `needs_reindex = true` (skip ≠ not written).
 */
export function planLegacyMigration(
  rows: readonly LegacyVectorRow[],
  activeModel: string,
): MigrationPlan {
  const plan: MigrationPlan = {
    scanned: rows.length,
    migrated: 0,
    skipped: 0,
    mismatch: 0,
    skippedByReason: {},
    mismatchByReason: {},
    byType: {},
    rows: [],
  };
  for (const row of rows) {
    const type = row.type ?? 'unknown';
    plan.byType[type] = (plan.byType[type] ?? 0) + 1;
    const decoded = decodeFloat32Vector(row.vector);
    const verdict = classifyLegacyVector(decoded, activeModel);
    const text = buildEmbeddingText(row.summary, row.content);
    const hash = contentHash(text);
    if (verdict.kind === 'migratable' && decoded) {
      plan.migrated += 1;
      plan.rows.push({
        entryId: row.id,
        bytes: row.vector,
        embedding: toPgVectorLiteral(decoded.values),
        model: activeModel,
        dimensions: DIMENSIONS,
        contentHash: hash,
        source: row.source ?? null,
        backendKind: 'onnx',
        needsReindex: false,
        provenanceSource: 'legacy_bytea_converted',
        provenanceConfidence: 'measured',
      });
      continue;
    }
    plan.skipped += 1;
    const reason = verdict.kind === 'skip' ? verdict.reason : 'unknown';
    plan.skippedByReason[reason] = (plan.skippedByReason[reason] ?? 0) + 1;
    const identity = skipRowIdentity(reason);
    plan.rows.push({
      entryId: row.id,
      bytes: row.vector,
      embedding: null,
      model: identity.model,
      dimensions: DIMENSIONS,
      contentHash: hash,
      source: row.source ?? null,
      backendKind: identity.backendKind,
      needsReindex: identity.needsReindex,
      provenanceSource: identity.model === HASH_BACKEND_MODEL
        ? 'legacy_bytea_hash_space' : 'legacy_bytea_converted',
      provenanceConfidence: 'measured',
    });
  }
  return plan;
}

/** The UPSERT statement of the migration (the `ON CONFLICT` needs the D-2 index). */
export const MIGRATION_UPSERT_SQL = `INSERT INTO knowledge_vectors
  (entry_id, vector, embedding, model, dimensions, content_hash, source,
   backend_kind, needs_reindex, provenance_source, provenance_confidence, embedded_at)
  VALUES (?, ?, ?::vector, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
  ON CONFLICT (entry_id) DO UPDATE SET
    vector = EXCLUDED.vector, embedding = EXCLUDED.embedding, model = EXCLUDED.model,
    dimensions = EXCLUDED.dimensions, content_hash = EXCLUDED.content_hash,
    source = EXCLUDED.source, backend_kind = EXCLUDED.backend_kind,
    needs_reindex = EXCLUDED.needs_reindex, provenance_source = EXCLUDED.provenance_source,
    provenance_confidence = EXCLUDED.provenance_confidence, embedded_at = EXCLUDED.embedded_at`;

/**
 * Apply the plan — one transaction per batch (TDD §7.2 M-3/M-4).
 *
 * A crash mid-run leaves a consistent partial state: the write is an
 * idempotent UPSERT on a unique index, so a re-run resumes (AC-A.8).
 */
export async function applyMigrationPlan(
  db: DatabaseAdapter,
  rows: readonly MigrationPlanRow[],
  batchSize = 500,
): Promise<number> {
  let applied = 0;
  for (let i = 0; i < rows.length; i += batchSize) {
    const batch = rows.slice(i, i + batchSize);
    await db.transactionAsync(async () => {
      for (const row of batch) {
        await db.runAsync(MIGRATION_UPSERT_SQL, [
          row.entryId, row.bytes, row.embedding, row.model, row.dimensions,
          row.contentHash, row.source, row.backendKind, row.needsReindex,
          row.provenanceSource, row.provenanceConfidence,
        ]);
        applied += 1;
      }
    });
  }
  return applied;
}
