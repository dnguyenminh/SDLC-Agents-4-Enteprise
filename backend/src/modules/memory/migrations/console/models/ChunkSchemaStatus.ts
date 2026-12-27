/**
 * SA4E-479 — model of the read-only schema status of the Admin Migrations
 * Console (Delta 1). Pure data shape; the probe lives in
 * `schema/ChunkSchemaStatus.ts` and the wire-level zod mirror in
 * `models/api-schemas.ts`.
 */

/** Presence of the two console tables (TDD section 9). */
export interface ConsoleTablesPresence {
  readonly migration_jobs: boolean;
  readonly migration_backups: boolean;
}

/** Presence of the two generation tables (controlled v022). */
export interface GenerationTablesPresence {
  readonly generation_citations: boolean;
  readonly generation_jobs: boolean;
}

/**
 * The read-only schema status consumed by the Admin Migrations list.
 *
 * `missing` enumerates ROOT-CAUSE absent objects of the hybrid chunk schema:
 * a missing table is reported by name; the 020 column/index are reported only
 * when their owning table exists (a missing table already implies them).
 */
export interface ChunkSchemaStatus {
  /** True when ANY hybrid chunk schema object is absent. */
  readonly hybridChunkSchemaMissing: boolean;
  /** Names of the absent hybrid chunk schema objects (deterministic order). */
  readonly missing: string[];
  /** Versions found in `kb_schema_ledger`, ascending. */
  readonly ledgerVersions: number[];
  readonly consoleTables: ConsoleTablesPresence;
  readonly generationTables: GenerationTablesPresence;
}