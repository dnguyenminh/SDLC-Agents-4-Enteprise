/**
 * PostgreSQL FK-covering indexes for the V6 code-index tables (idempotent DDL).
 *
 * Without these indexes, deleting rows from parent tables (`symbol_relationship`,
 * `symbol_occurrence`, `code_symbol`, `code_chunk`, `source_file_revision`)
 * triggers full sequential scans on the child tables (`relationship_evidence`,
 * `code_embedding`, etc.) — turning small project cleanups into 30+ minute
 * lock-holding scans.
 *
 * Every statement is idempotent (`IF NOT EXISTS`) so repeated startup runs are
 * fast no-ops once the indexes exist.
 */

export const V10_PG_FK_INDEXES_DDL: readonly string[] = [
  `CREATE INDEX IF NOT EXISTS idx_rel_ev_rel_snap ON relationship_evidence (relationship_id, snapshot_id)`,
  `CREATE INDEX IF NOT EXISTS idx_rel_ev_occ_snap ON relationship_evidence (occurrence_id, snapshot_id)`,
  `CREATE INDEX IF NOT EXISTS idx_sym_rel_from_sym_snap ON symbol_relationship (from_symbol_id, snapshot_id)`,
  `CREATE INDEX IF NOT EXISTS idx_sym_rel_to_sym_snap ON symbol_relationship (to_symbol_id, snapshot_id)`,
  `CREATE INDEX IF NOT EXISTS idx_code_emb_chunk_id ON code_embedding (chunk_id)`,
  `CREATE INDEX IF NOT EXISTS idx_code_chunk_sym_snap ON code_chunk (symbol_id, snapshot_id)`,
  `CREATE INDEX IF NOT EXISTS idx_sym_occ_sym_snap ON symbol_occurrence (symbol_id, snapshot_id)`,
  `CREATE INDEX IF NOT EXISTS idx_sym_occ_sfr_id ON symbol_occurrence (sfr_id)`,
  `CREATE INDEX IF NOT EXISTS idx_code_sym_sfr_id ON code_symbol (sfr_id)`,
  `CREATE INDEX IF NOT EXISTS idx_code_chunk_sfr_id ON code_chunk (sfr_id)`,
];

/** Apply V10 PostgreSQL FK-covering indexes sequentially (idempotent). */
export async function applyMigrationV10FkIndexesPg(exec: (sql: string) => Promise<unknown>): Promise<void> {
  for (const ddl of V10_PG_FK_INDEXES_DDL) {
    await exec(ddl);
  }
}
