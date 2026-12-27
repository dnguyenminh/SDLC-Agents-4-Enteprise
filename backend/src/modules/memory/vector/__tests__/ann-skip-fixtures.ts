/**
 * The skip / quarantine fixtures of the SA4E-467 ANN integration suite.
 *
 * The rows inserted here are the AC-A.7 cases: a wrong dimension, a wrong
 * model and a quarantined hash row. Each one must be SKIPPED, never scored.
 */

import type { PgFixture } from './pg-fixture.js';
import { toBytes, toLiteral, MODEL } from './onnx-corpus.js';

/** The embedding dimensionality. */
export const DIMENSIONS = 384;

/** Insert a single out-of-band row (the skip / quarantine fixtures). */
export async function insertRow(
  fx: PgFixture,
  entryId: number,
  vector: Float32Array,
  opts: {
    model?: string;
    dimensions?: number;
    backendKind?: string;
    needsReindex?: boolean;
    embedding?: string | null;
  },
): Promise<void> {
  await fx.client.query(
    `INSERT INTO knowledge_vectors
       (entry_id, vector, embedding, model, dimensions, content_hash, source,
        backend_kind, needs_reindex, provenance_source, provenance_confidence)
     VALUES ($1, $2, $3::vector, $4, $5, '', 'x', $6, $7, 'onnx_reembed', 'verified_recompute')`,
    [
      entryId,
      toBytes(vector),
      opts.embedding === null ? null : (opts.embedding ?? toLiteral(vector)),
      opts.model ?? MODEL,
      opts.dimensions ?? DIMENSIONS,
      opts.backendKind ?? 'onnx',
      opts.needsReindex ?? false,
    ],
  );
}
