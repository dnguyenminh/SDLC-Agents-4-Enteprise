/**
 * SA4E-411 DEV-FIX-2 — Migration V8: per-run event sequence.
 *
 * Why: `agent_event.id` is a GLOBAL AUTOINCREMENT, so "consecutive ids per
 * run" (SSE replay AC-16, contiguity check) is false as soon as two runs
 * append interleaved. V8 adds `run_seq` (1,2,3… per agent_run), assigned by an
 * AFTER INSERT trigger inside the same statement (no read-modify-write race),
 * and made unique per run. The SSE `Last-Event-ID` cursor becomes `run_seq`.
 *
 *
 * Also adds staged_patch (SEC-02): the structured patch that a change_set /
 * approval refers to, stored at stage time and immutable afterwards, so the
 * apply step reads the APPROVED patch from the DB instead of trusting a caller.
 *
 * Additive + idempotent; V6/V7 are not touched.
 */
import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import pino from 'pino';

const logger = pino({ name: 'migration-v8' });

const V8_BACKFILL = `
UPDATE agent_event SET run_seq = (
  SELECT COUNT(*) FROM agent_event e2
  WHERE e2.agent_run_id = agent_event.agent_run_id AND e2.id <= agent_event.id
) WHERE run_seq IS NULL;`;

const V8_OBJECTS = `
CREATE UNIQUE INDEX IF NOT EXISTS uq_16k_aevent_run_seq ON agent_event(agent_run_id, run_seq);
CREATE TRIGGER IF NOT EXISTS trg_16k_aevent_run_seq
AFTER INSERT ON agent_event WHEN NEW.run_seq IS NULL
BEGIN
  UPDATE agent_event
  SET run_seq = (SELECT COALESCE(MAX(run_seq), 0) + 1 FROM agent_event WHERE agent_run_id = NEW.agent_run_id)
  WHERE id = NEW.id;
END;

-- SEC-02
CREATE TABLE IF NOT EXISTS staged_patch (
  change_set_id         TEXT PRIMARY KEY REFERENCES change_set(id),
  project_id            TEXT NOT NULL,
  workspace_id          TEXT NOT NULL,
  base_revision         TEXT NOT NULL,
  file_path             TEXT NOT NULL,
  original_content_hash TEXT NOT NULL,
  expected_new_hash     TEXT NOT NULL,
  diff                  TEXT NOT NULL,
  diff_hash             TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS trg_16k_staged_patch_immutable
BEFORE UPDATE ON staged_patch
BEGIN
  SELECT RAISE(ABORT, 'SA4E-424: staged_patch is immutable once recorded');
END;`;

async function hasRunSeq(db: QueryDatabaseAdapter): Promise<boolean> {
  const cols = await db.allAsync<{ name: string }>(`PRAGMA table_info(agent_event)`);
  return cols.some((c) => c.name === 'run_seq');
}

/** Apply V8. Requires agent_event (created by V6/V7). */
export async function applyMigrationV8(db: QueryDatabaseAdapter): Promise<void> {
  try {
    if (!(await hasRunSeq(db))) await db.execAsync(`ALTER TABLE agent_event ADD COLUMN run_seq INTEGER;`);
    await db.execAsync(V8_BACKFILL);
    await db.execAsync(V8_OBJECTS);
    await db.runAsync('INSERT OR REPLACE INTO schema_version (version) VALUES (?)', [8]);
    logger.info('[migrations] V8: agent_event.run_seq (per-run SSE sequence)');
  } catch (err) {
    logger.error({ err }, '[migrations] V8 error:');
    throw err;
  }
}
