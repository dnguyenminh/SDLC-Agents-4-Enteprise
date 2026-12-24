/**
 * PendingTaskRepository — SA4E-44 (base)
 * Shared database access for the pending_tasks table via DatabaseAdapter.
 * SA4E-53: async API for PostgreSQL compatibility.
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { DialectHelper } from '../../../database/dialect/DialectHelper.js';
import pino from 'pino';

const baseLogger = pino({ name: 'pending-task-repository' });

/** Base class owning the adapter + dialect helpers shared by all query groups. */
export abstract class PendingTaskRepositoryBase {
  protected readonly dialect: DialectHelper;
  /** SA4E-468: the memoized column set of `pending_tasks` in the live schema. */
  private columnsCache: Set<string> | null = null;

  constructor(protected readonly db: DatabaseAdapter) {
    this.dialect = new DialectHelper(db.getEngine());
  }

  /**
   * The columns of `pending_tasks` in the LIVE schema (memoized).
   *
   * SA4E-468: the backlog columns (`content_hash` / `next_attempt_at` /
   * `error_class`) only exist after the `009-pending-task-backlog` migration,
   * and `dead_lettered_at` is lost by the legacy SQLite rebuild — the feature
   * detection keeps every write path working on a pre-migration schema
   * instead of failing with "no such column".
   */
  protected async pendingTaskColumns(): Promise<Set<string>> {
    if (this.columnsCache) return this.columnsCache;
    try {
      const rows = await this.db.allAsync<{ name: string }>(
        this.dialect.columnExistsQuery('pending_tasks'),
      );
      this.columnsCache = new Set(rows.map((row) => row.name));
    } catch (err) {
      // A failed probe must NOT look like 'no column exists' (every write would
      // silently drop its columns): log and rethrow (SA4E-468 G6).
      baseLogger.error({ err }, '[pending-tasks] the column probe failed');
      throw err;
    }
    return this.columnsCache;
  }

  /** Does the live schema carry the column? */
  protected async hasColumn(name: string): Promise<boolean> {
    return (await this.pendingTaskColumns()).has(name);
  }

  /** The `SET` fragment of an UPDATE — only the columns the live schema has. */
  protected async buildSetClause(
    entries: Array<{ column: string; value: string; param?: unknown }>,
  ): Promise<{ clause: string; params: unknown[] }> {
    const columns = await this.pendingTaskColumns();
    const params: unknown[] = [];
    const parts: string[] = [];
    for (const entry of entries) {
      if (!columns.has(entry.column)) continue;
      parts.push(`${entry.column} = ${entry.param === undefined ? entry.value : '?'}`);
      if (entry.param !== undefined) params.push(entry.param);
    }
    return { clause: parts.join(', '), params };
  }
}
