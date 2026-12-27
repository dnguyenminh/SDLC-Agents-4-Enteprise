/**
 * The plan-row builders of the legacy bytea → pgvector migration — SA4E-467 (TDD §4.6).
 * Split out of `vector-migration.ts` (200-line file gate).
 */
import { toPgVectorLiteral } from './bytea-to-vector.js';
import { skipRowIdentity } from './provenance.js';
import type { LegacyVectorRow, MigrationPlanRow } from './vector-migration.js';
/** The expected dimensionality of the store. */
const DIMENSIONS = 384;
/** The plan row of a migratable (ONNX space) legacy vector. */
export function migratedPlanRow(
  row: LegacyVectorRow, values: Float32Array, activeModel: string, hash: string,
): MigrationPlanRow {
  return {
    entryId: row.id,
    bytes: row.vector,
    embedding: toPgVectorLiteral(values),
    model: activeModel,
    dimensions: DIMENSIONS,
    contentHash: hash,
    source: row.source ?? null,
    backendKind: 'onnx',
    needsReindex: false,
    provenanceSource: 'legacy_bytea_converted',
    provenanceConfidence: 'measured',
  };
}
/** The plan row of a skipped legacy vector — it keeps its bytes, no embedding (skip ≠ not written). */
export function skippedPlanRow(row: LegacyVectorRow, reason: string, hash: string): MigrationPlanRow {
  const identity = skipRowIdentity(reason);
  return {
    entryId: row.id,
    bytes: row.vector,
    embedding: null,
    model: identity.model,
    dimensions: DIMENSIONS,
    contentHash: hash,
    source: row.source ?? null,
    backendKind: identity.backendKind,
    needsReindex: identity.needsReindex,
    provenanceSource: identity.provenanceSource,
    provenanceConfidence: 'measured',
  };
}
