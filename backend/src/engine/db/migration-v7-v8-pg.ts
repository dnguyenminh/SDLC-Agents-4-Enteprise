/**
 * SA4E-411 — PostgreSQL parity for Migration V7 & V8 (idempotent DDL).
 *
 * Brings PostgreSQL to exact parity with SQLite migration-v7.ts + migration-v8.ts:
 *  - code_chunk.sfr_id nullable (V7)
 *  - agent_event.run_seq per-run sequence column, backfill, unique index + BEFORE INSERT trigger (V8)
 *  - staged_patch table + immutability BEFORE UPDATE trigger (V8 / SEC-02)
 *
 * Every statement is idempotent (IF NOT EXISTS / CREATE OR REPLACE / DO $$ guard)
 * so repeated startup runs are safe no-ops.
 */

export const V7_V8_PG_DDL: readonly string[] = [
  `ALTER TABLE code_chunk ALTER COLUMN sfr_id DROP NOT NULL`,

  `CREATE TABLE IF NOT EXISTS code_chunk_fts (
     chunk_id TEXT PRIMARY KEY REFERENCES code_chunk(id) ON DELETE CASCADE,
     content TEXT NOT NULL
   )`,

  `CREATE INDEX IF NOT EXISTS idx_code_chunk_fts_tsv
     ON code_chunk_fts USING GIN (to_tsvector('simple', content))`,

  `ALTER TABLE agent_event ADD COLUMN IF NOT EXISTS run_seq INTEGER`,

  `UPDATE agent_event ae SET run_seq = sub.seq
   FROM (
     SELECT id, ROW_NUMBER() OVER (PARTITION BY agent_run_id ORDER BY id) AS seq
     FROM agent_event
   ) sub
   WHERE ae.id = sub.id AND ae.run_seq IS NULL`,

  `CREATE UNIQUE INDEX IF NOT EXISTS uq_16k_aevent_run_seq
   ON agent_event(agent_run_id, run_seq)`,

  `CREATE OR REPLACE FUNCTION fn_16k_aevent_run_seq() RETURNS TRIGGER AS $$
   BEGIN
     IF NEW.run_seq IS NULL THEN
       -- SA4E-445: serialize per-run allocation (two concurrent inserts would
       -- otherwise read the same MAX(run_seq) and violate the unique index).
       PERFORM pg_advisory_xact_lock(hashtext(NEW.agent_run_id));
       SELECT COALESCE(MAX(run_seq), 0) + 1 INTO NEW.run_seq
       FROM agent_event WHERE agent_run_id = NEW.agent_run_id;
     END IF;
     RETURN NEW;
   END;
   $$ LANGUAGE plpgsql`,

  `DO $$
   BEGIN
     DROP TRIGGER IF EXISTS trg_16k_aevent_run_seq ON agent_event;
     CREATE TRIGGER trg_16k_aevent_run_seq
     BEFORE INSERT ON agent_event
     FOR EACH ROW EXECUTE FUNCTION fn_16k_aevent_run_seq();
   END $$`,

  `CREATE TABLE IF NOT EXISTS staged_patch (
     change_set_id         TEXT PRIMARY KEY REFERENCES change_set(id),
     project_id            TEXT NOT NULL,
     workspace_id          TEXT NOT NULL,
     base_revision         TEXT NOT NULL,
     file_path             TEXT NOT NULL,
     original_content_hash TEXT NOT NULL,
     expected_new_hash     TEXT NOT NULL,
     diff                  TEXT NOT NULL,
     diff_hash             TEXT NOT NULL
   )`,

  `CREATE OR REPLACE FUNCTION fn_16k_staged_patch_immutable() RETURNS TRIGGER AS $$
   BEGIN
     RAISE EXCEPTION 'SA4E-424: staged_patch is immutable once recorded';
   END;
   $$ LANGUAGE plpgsql`,

  `DO $$
   BEGIN
     DROP TRIGGER IF EXISTS trg_16k_staged_patch_immutable ON staged_patch;
     CREATE TRIGGER trg_16k_staged_patch_immutable
     BEFORE UPDATE OR DELETE ON staged_patch
     FOR EACH ROW EXECUTE FUNCTION fn_16k_staged_patch_immutable();
   END $$`,
];

/** Apply V7 + V8 PostgreSQL additive statements sequentially (idempotent). */
export async function applyMigrationV7V8Pg(exec: (sql: string) => Promise<unknown>): Promise<void> {
  for (const ddl of V7_V8_PG_DDL) {
    await exec(ddl);
  }
}
