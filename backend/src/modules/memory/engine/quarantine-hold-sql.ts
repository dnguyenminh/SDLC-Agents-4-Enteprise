/**
 * SA4E-461 / B-19 — SQL predicate that hides an entry with an OPEN quarantine
 * hold (`knowledge_quarantine.resolution IS NULL`). A held entry is never
 * searchable: the predicate is applied by the BM25 search and by the hybrid
 * fusion (which every vector/graph candidate passes through).
 *
 * The side table arrives with migration 010. On a database that has not been
 * migrated no hold can exist, so the predicate is a no-op there. The probe
 * runs OUTSIDE any transaction and only a positive result is cached.
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';

/** Adapters whose `knowledge_quarantine` table is known to exist. */
const KNOWN_PRESENT = new WeakSet<DatabaseAdapter>();

/** Does the live schema carry `knowledge_quarantine`? */
async function hasQuarantineTable(db: DatabaseAdapter): Promise<boolean> {
  if (KNOWN_PRESENT.has(db)) return true;
  const sql = db.getEngine() === 'postgresql'
    ? `SELECT 1 AS present FROM information_schema.tables
        WHERE table_schema = current_schema() AND table_name = 'knowledge_quarantine'`
    : `SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'knowledge_quarantine'`;
  const rows = await db.allAsync<{ present: number }>(sql);
  if (rows.length > 0) KNOWN_PRESENT.add(db);
  return rows.length > 0;
}

/**
 * @param db - the adapter the search runs on
 * @param entryIdColumn - the `knowledge_entries.id` column reference (e.g. `ke.id`)
 * @returns a WHERE fragment without bind parameters (`1=1` when no hold table exists)
 */
export async function notHeldClause(db: DatabaseAdapter, entryIdColumn: string): Promise<string> {
  if (!(await hasQuarantineTable(db))) return '1=1';
  return `NOT EXISTS (SELECT 1 FROM knowledge_quarantine kq
    WHERE kq.entry_id = ${entryIdColumn} AND kq.resolution IS NULL)`;
}
