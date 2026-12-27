/**
 * Column introspection helper shared by the migration steps / ensures.
 *
 * Split out of migration-steps.ts so that migration-graph-steps.ts can reuse it
 * without creating an import cycle (migration-steps re-exports both modules).
 */

import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';

/** Get set of column names for a table via pragma_table_info. */
export async function getExistingColumns(
  db: QueryDatabaseAdapter, table: string,
): Promise<Set<string>> {
  const rows = await db.allAsync<{ name: string }>(`PRAGMA table_info('${table}')`);
  return new Set(rows.map(r => r.name));
}
