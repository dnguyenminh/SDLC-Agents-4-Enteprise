/**
 * The schema probes of the KB vector store stats — SA4E-467 (TDD §6.1).
 *
 * ENGINE PARITY: the `embedding` column is PostgreSQL-only (TDD §4.4 D-3) —
 * SQLite keeps the BLOB `vector` column as its ANN source ⇒ the probes
 * adapt to the measured schema instead of assuming pgvector.
 */
import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';

/** The group-by counts of one column. */
export async function groupCount(
  db: DatabaseAdapter,
  column: string,
  filter?: string,
): Promise<Record<string, number>> {
  const where = filter ? ` WHERE ${column} = ?` : '';
  const params = filter ? [filter] : [];
  const rows = await db.allAsync<{ key: string | null; cnt: number }>(
    `SELECT ${column} AS key, COUNT(*) AS cnt FROM knowledge_vectors${where} GROUP BY 1`,
    params,
  );
  const out: Record<string, number> = {};
  for (const row of rows) out[String(row.key ?? 'null')] = Number(row.cnt);
  return out;
}

/** true when the column exists — the schema is engine-specific (TDD §4.4). */
export async function hasColumn(
  db: DatabaseAdapter,
  table: string,
  column: string,
): Promise<boolean> {
  if (db.getEngine() === 'postgresql') {
    const row = await db.getAsync<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = ? AND column_name = ?`,
      [table, column]);
    return Number(row?.cnt ?? 0) > 0;
  }
  const rows = await db.allAsync<{ name: string }>(
    `SELECT name FROM pragma_table_info('${table}')`);
  return rows.some((r) => r.name === column);
}
