/**
 * The UPSERT SQL of the KB vector store — SA4E-467 (TDD §4.3, §4.6).
 *
 * The `embedding` column is PostgreSQL-only (TDD §4.4 D-3) ⇒ the SQLite
 * dialect omits it and keeps the BLOB `vector` column as its ANN source.
 */

/** The `now` expression of the dialect. */
export type NowExpression = string;

/** The UPSERT statement (the `ON CONFLICT (entry_id)` target needs D-2). */
export function buildUpsertSql(isPostgres: boolean, now: NowExpression): string {
  return isPostgres ? buildPgUpsertSql(now) : buildSqliteUpsertSql(now);
}
/** PostgreSQL form — carries the `embedding` pgvector column. */
function buildPgUpsertSql(now: NowExpression): string {
  return `INSERT INTO knowledge_vectors
    (entry_id, vector, embedding, model, dimensions, content_hash, source,
     backend_kind, needs_reindex, provenance_source, provenance_confidence, embedded_at)
    VALUES (?, ?, ?::vector, ?, ?, ?, ?, ?, ?, ?, ?, ${now})
    ON CONFLICT (entry_id) DO UPDATE SET
      vector = EXCLUDED.vector, embedding = EXCLUDED.embedding, model = EXCLUDED.model,
      dimensions = EXCLUDED.dimensions, content_hash = EXCLUDED.content_hash,
      source = EXCLUDED.source, backend_kind = EXCLUDED.backend_kind,
      needs_reindex = EXCLUDED.needs_reindex, provenance_source = EXCLUDED.provenance_source,
      provenance_confidence = EXCLUDED.provenance_confidence, embedded_at = EXCLUDED.embedded_at`;
}
/** SQLite form — no `embedding` column, the BLOB `vector` stays the ANN source. */
function buildSqliteUpsertSql(now: NowExpression): string {
  return `INSERT INTO knowledge_vectors
    (entry_id, vector, model, dimensions, content_hash, source,
     backend_kind, needs_reindex, provenance_source, provenance_confidence, embedded_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${now})
    ON CONFLICT (entry_id) DO UPDATE SET
      vector = EXCLUDED.vector, model = EXCLUDED.model, dimensions = EXCLUDED.dimensions,
      content_hash = EXCLUDED.content_hash, source = EXCLUDED.source,
      backend_kind = EXCLUDED.backend_kind, needs_reindex = EXCLUDED.needs_reindex,
      provenance_source = EXCLUDED.provenance_source,
      provenance_confidence = EXCLUDED.provenance_confidence, embedded_at = EXCLUDED.embedded_at`;
}

/** The UPSERT parameters (the PostgreSQL form carries the pgvector literal). */
export function buildUpsertParams(
  isPostgres: boolean,
  row: {
    entryId: number;
    vector: Buffer | null;
    embeddingLiteral: string | null;
    model: string | null;
    dimensions: number;
    contentHash: string;
    source: string | null;
    backendKind: string;
    needsReindex: boolean;
    provenanceSource: string | null;
    provenanceConfidence: string | null;
  },
): unknown[] {
  const common = [row.model, row.dimensions, row.contentHash, row.source,
    row.backendKind, row.needsReindex, row.provenanceSource, row.provenanceConfidence];
  if (isPostgres) {
    return [row.entryId, row.vector, row.embeddingLiteral, ...common];
  }
  return [row.entryId, row.vector, ...common];
}
