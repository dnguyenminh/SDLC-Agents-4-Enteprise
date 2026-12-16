/**
 * Shared vector-store types — SA4E-467 (TDD §4.2, §5.2).
 *
 * The logical schema is engine-neutral (TDD §4.2): the same columns and the
 * same semantics exist on PostgreSQL and SQLite. Only the ANN capability
 * differs — PostgreSQL carries the pgvector `embedding` column, SQLite keeps
 * the bytea/blob `vector` column as its ANN source.
 */

/** The embedding backend that produced a vector. */
export type VectorBackendKind = 'onnx' | 'hash' | 'unknown';

/** How the vector row was produced (TDD §4.2). */
export type VectorProvenanceSource =
  | 'legacy_bytea_converted'
  | 'legacy_bytea_hash_space'
  | 'legacy_bytea_unclassified'
  | 'onnx_reembed'
  | 'live_onnx'
  | 'live_hash';

/** How confident the provenance verdict is (TDD §4.2). */
export type VectorProvenanceConfidence = 'measured' | 'verified_recompute' | 'assumed';

/** A decoded float32 vector + the measurements the verdict function needs. */
export interface DecodedVector {
  readonly values: Float32Array;
  readonly norm: number;
  readonly hasNegativeComponent: boolean;
  readonly isFinite: boolean;
}

/** The verdict of the legacy-vector classifier (TDD §4.6.2). */
export type ProvenanceVerdict =
  | {
    readonly kind: 'migratable';
    readonly backendKind: 'onnx';
    readonly model: string;
    readonly confidence: 'measured' | 'verified_recompute';
  }
  | { readonly kind: 'skip'; readonly reason: string };

/** One row of the canonical KB vector store. */
export interface KnowledgeVectorRow {
  entryId: number;
  /** The canonical cross-engine vector (bytea / BLOB). */
  vector: Buffer | null;
  /** The pgvector text literal — null on SQLite and for quarantined rows. */
  embeddingLiteral: string | null;
  model: string | null;
  dimensions: number;
  contentHash: string;
  source: string | null;
  backendKind: VectorBackendKind;
  needsReindex: boolean;
  provenanceSource: VectorProvenanceSource | null;
  provenanceConfidence: VectorProvenanceConfidence | null;
}

/** One search result (TDD §5.2). */
export interface VectorSearchHit {
  readonly entryId: number;
  /** Cosine similarity in [-1, 1]; higher is better. */
  readonly score: number;
  readonly source: string | null;
  readonly type: string;
  readonly summary: string;
  readonly retrievalMode: 'ann' | 'exact_scan_fallback';
}

/** Search knobs (TDD §5.2, §8.3). */
export interface VectorSearchOptions {
  readonly limit?: number;
  readonly efSearch?: number;
  readonly model?: string;
  readonly projectId?: string;
}

/** The search result contract (TDD §5.2). */
export interface VectorSearchResult {
  readonly hits: VectorSearchHit[];
  readonly mode: 'ann' | 'exact_scan_fallback';
  /** true whenever the fallback strategy produced the result. */
  readonly degraded: boolean;
  readonly skipped: { dimension: number; model: number };
}

/** Drain knobs (TDD §5.2, §11.2). */
export interface VectorDrainOptions {
  readonly limit: number;
  readonly batchSize: number;
  readonly concurrency: number;
  readonly dryRun: boolean;
}

/** The drain report (TDD §5.2, §11.2 D-7). */
export interface VectorDrainReport {
  readonly claimed: number;
  readonly completed: number;
  readonly failed: number;
  readonly deadLettered: number;
  readonly skipped: number;
  readonly errors: Array<{ taskId: number; error: string }>;
}

/** The migration report (TDD §6.3). */
export interface MigrateReport {
  mode: string;
  scanned: number;
  migrated: number;
  skipped: number;
  mismatch: number;
  skippedByReason: Record<string, number>;
  mismatchByReason: Record<string, number>;
  byType: Record<string, number>;
  checksumBefore: string;
  checksumAfter: string;
  durationMs: number;
  measuredAt: string;
  /** The measured engine — every artefact carries it (TDD §4.8.2.1). */
  engine: MigrateEngineInfo;
}

/** The measured engine metadata carried by every report (TDD §4.8.2.1). */
export interface MigrateEngineInfo {
  pgVersion: string;
  pgvectorVersion: string;
  database: string;
  host: string;
  endpoint: string;
  target: 'uat' | 'prod' | 'unknown';
}
