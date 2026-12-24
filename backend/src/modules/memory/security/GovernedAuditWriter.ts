/**
 * GovernedAuditWriter — the B-22 actor-attributed audit (TDD §7.3).
 *
 * Every governed operation writes EXACTLY ONE `memory_audit` row that carries
 * the actor, the actor source, the project, the scope and the entry. The
 * details are counts, verdicts and reason codes ONLY — never raw content and
 * never a secret.
 *
 * The attribution columns (`project_id`, `actor`, `actor_source`) arrive with
 * the controlled migration 010 ⇒ the writer probes the live schema and falls
 * back to the legacy shape when the columns are absent (a DB that has not
 * been migrated yet still gets its audit row — the attribution is added by
 * the migration, never by a silent DROP).
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import type { Actor } from './ActorResolver.js';

/** The governed operations (TDD §7.3 + SA4E-461 §5.7.6 pt 1 — kb-graph family). */
export type GovernedAuditOperation =
  | 'INGEST' | 'INGEST_FILE' | 'SEARCH' | 'CONTEXT_BUILD' | 'ANSWER' | 'CITATION'
  | 'QUARANTINE' | 'PROMOTE' | 'DISMISS' | 'BLOCK' | 'REINDEX'
  | 'GRAPH_WRITE' | 'GRAPH_SCOPE_VIOLATION' | 'INGEST_URL';

export interface GovernedAuditEvent {
  operation: GovernedAuditOperation;
  projectId: string;
  scope: string;
  entryId?: number | null;
  chunkId?: number | null;
  actor: Actor;
  sessionId?: string | null;
  details?: Record<string, unknown>;
}

/** A detail value is kept only when it is a count, a flag or a reason code. */
const CODE_PATTERN = /^[A-Z0-9_:. /-]{1,64}$/;

/** The enum values of the governed pipeline (they are codes, not content). */
const ENUM_VALUES = new Set([
  'trusted', 'unverified', 'suspicious', 'web', 'none', 'quarantined', 'blocked',
  'promoted', 'dismissed',
]);

export class GovernedAuditWriter {
  /** Positive probe result — the columns never disappear, so only 	rue is cached. */
  private attributionKnown = false;

  constructor(private readonly db: DatabaseAdapter) {}

  /** Write the audit row of ONE operation. */
  async write(event: GovernedAuditEvent): Promise<void> {
    const details = redactDetails(event.details, event.chunkId);
    if (await this.probeAttribution()) {
      await this.db.runAsync(
        `INSERT INTO memory_audit (operation, entry_id, session_id, details, project_id, actor, actor_source)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [event.operation, event.entryId ?? null, event.sessionId ?? null, details,
          event.projectId, event.actor.actor, event.actor.actorSource],
      );
      return;
    }
    await this.db.runAsync(
      `INSERT INTO memory_audit (operation, entry_id, session_id, details) VALUES (?, ?, ?, ?)`,
      [event.operation, event.entryId ?? null, event.sessionId ?? null, details],
    );
  }

  /**
   * Run the state change + its audit row in ONE transaction.
   *
   * A failing audit ROLLS BACK the state change (TDD §7.3).
   */
  async writeInTransaction<T>(event: GovernedAuditEvent, change: () => Promise<T>): Promise<T> {
    // Schema probe BEFORE the transaction: a failing probe would abort a PG tx.
    await this.probeAttribution();
    return this.db.transactionAsync(async () => {
      const result = await change();
      await this.write(event);
      return result;
    });
  }


  /** Probe once (cached when positive); inside a transaction the cached value is used. */
  private async probeAttribution(): Promise<boolean> {
    if (this.attributionKnown) return true;
    this.attributionKnown = await this.hasAttributionColumns();
    return this.attributionKnown;
  }

  /** Does the live `memory_audit` carry the B-22 attribution columns? */
  private async hasAttributionColumns(): Promise<boolean> {
    const sql = this.db.getEngine() === 'postgresql'
      ? `SELECT column_name FROM information_schema.columns
          WHERE table_schema = current_schema() AND table_name = 'memory_audit'
            AND column_name IN ('project_id', 'actor', 'actor_source')`
      : `SELECT name AS column_name FROM pragma_table_info('memory_audit')
          WHERE name IN ('project_id', 'actor', 'actor_source')`;
    const rows = await this.db.allAsync<{ column_name: string }>(sql);
    return rows.length >= 3;
  }
}

/**
 * The redacted details of an audit row.
 *
 * A count, a flag or a reason code is kept; anything else (a content, a
 * secret, a free text) is DROPPED — the audit never stores raw content.
 */
export function redactDetails(
  details?: Record<string, unknown>, chunkId?: number | null,
): string | null {
  const safe: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(details ?? {})) {
    if (typeof value === 'number' || typeof value === 'boolean') { safe[key] = value; continue; }
    if (typeof value === 'string' && (CODE_PATTERN.test(value) || ENUM_VALUES.has(value))) {
      safe[key] = value;
    }
  }
  if (chunkId !== undefined && chunkId !== null) safe.chunk_id = chunkId;
  return Object.keys(safe).length > 0 ? JSON.stringify(safe) : null;
}
