/**
 * The legacy-pool counters of the KB vector store — SA4E-467 (TDD §6.1).
 *
 * N6 (v2.0): `skippedByReason` is keyed by the SKIP REASON of the verdict
 * function (§4.6.2) — `hash_backend_signature_not_comparable`,
 * `byte_length_or_not_finite`, `l2_norm_out_of_range:<value>` — NEVER by
 * `provenance_source`. The two vocabularies must not be mixed:
 *   - `provenance_source` describes WHERE a row came from
 *     (`vectors.byProvenanceSource`),
 *   - the skip reason describes WHY a row was skipped.
 *
 * The reason breakdown is a property of the MIGRATION RUN (a row skipped for
 * `byte_length_or_not_finite` may be re-embedded later ⇒ its reason stays a
 * historical fact) ⇒ it is read from the migration artefact. The artefact is
 * only applied to the database it was measured on; another database (the
 * SQLite parity fixture, another PostgreSQL database) falls back to the
 * DB-derived quarantine count.
 */
import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { readMigrationArtefact } from './kb-vector-migration-artefact.js';
import { groupCount } from './kb-vector-schema-probe.js';

/** The `legacyPool` block of the stats payload (TDD §6.1). */
export interface LegacyPoolPayload {
  knowledgeEntriesWithVector: number;
  migrated: number;
  skipped: number;
  skippedByReason: Record<string, number>;
  reembedded: number;
}

/** The current database of the connection (`null` on a non-PostgreSQL engine). */
async function currentDatabase(db: DatabaseAdapter): Promise<string | null> {
  if (db.getEngine() !== 'postgresql') return null;
  const row = await db.getAsync<{ db: string }>('SELECT current_database() AS db');
  return row?.db ?? null;
}

/** The rows the migration quarantined (the DB-derived fallback of `skipped`). */
async function countQuarantined(db: DatabaseAdapter): Promise<number> {
  const row = await db.getAsync<{ c: number }>(
    `SELECT COUNT(*) AS c FROM knowledge_vectors
      WHERE needs_reindex = TRUE OR backend_kind IN ('hash', 'unknown')`);
  return Number(row?.c ?? 0);
}

/**
 * Build the `legacyPool` block.
 *
 * `migrated` / `reembedded` are the DB counters (the current state), the
 * reason breakdown is the measured breakdown of the migration run.
 */
export async function buildLegacyPool(
  db: DatabaseAdapter,
  hasLegacyVector: boolean,
): Promise<LegacyPoolPayload> {
  const byProvenanceSource = await groupCount(db, 'provenance_source');
  const legacy = hasLegacyVector
    ? await db.getAsync<{ with_vector: number }>(
      'SELECT COUNT(*) AS with_vector FROM knowledge_entries WHERE vector IS NOT NULL')
    : undefined;
  const database = await currentDatabase(db);
  const migration = readMigrationArtefact(undefined, database);
  const skippedByReason = (migration.skippedByReason ?? {}) as Record<string, number>;
  const skipped = migration.measured
    ? Number(migration.skipped ?? 0)
    : await countQuarantined(db);
  return {
    knowledgeEntriesWithVector: Number(legacy?.with_vector ?? 0),
    migrated: Number(byProvenanceSource.legacy_bytea_converted ?? 0),
    skipped,
    skippedByReason,
    reembedded: Number(byProvenanceSource.onnx_reembed ?? 0),
  };
}
