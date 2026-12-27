/**
 * 009-pending-task-backlog — the DDL of the backlog migration — SA4E-468.
 *
 * TDD §7.1.3 (the schema change, idempotent, both engines) + the SM charter
 * (the dedupe index is PARTIAL: it only applies when `content_hash <> ''`).
 *
 * OWNED BY SA4E-468.
 */

/** The three columns the backlog needs on `pending_tasks`. */
export const BACKLOG_COLUMNS = ['content_hash', 'next_attempt_at', 'error_class'] as const;

/** The name of the partial unique index of the dedupe key. */
export const DEDUPE_INDEX_NAME = 'idx_pending_tasks_dedupe';

/** The name of the backoff-gate index. */
export const NEXT_ATTEMPT_INDEX_NAME = 'idx_pending_tasks_next_attempt';

/** The name of the error-class dashboard index. */
export const ERROR_CLASS_INDEX_NAME = 'idx_pending_tasks_error_class';

/**
 * The `ALTER TABLE ... ADD COLUMN` statements of one engine.
 *
 * PostgreSQL supports `IF NOT EXISTS`; SQLite does not — the runner probes
 * `PRAGMA table_info` first (the pattern of migrations/003-pending-tasks.ts).
 */
export function addColumnStatements(engine: string): string[] {
  if (engine === 'postgresql') {
    return [
      `ALTER TABLE pending_tasks ADD COLUMN IF NOT EXISTS content_hash TEXT DEFAULT ''`,
      `ALTER TABLE pending_tasks ADD COLUMN IF NOT EXISTS next_attempt_at TIMESTAMPTZ`,
      `ALTER TABLE pending_tasks ADD COLUMN IF NOT EXISTS error_class TEXT`,
    ];
  }
  return [
    `ALTER TABLE pending_tasks ADD COLUMN content_hash TEXT DEFAULT ''`,
    `ALTER TABLE pending_tasks ADD COLUMN next_attempt_at TEXT`,
    `ALTER TABLE pending_tasks ADD COLUMN error_class TEXT`,
  ];
}

/**
 * The index statements — identical on both engines (SQLite supports partial
 * indexes since 3.8.0).
 *
 * The dedupe index is PARTIAL on two predicates:
 *   - `content_hash <> ''` — a row whose hash could not be computed (an
 *     unparsable payload) must NEVER block another row (SM safety rule);
 *   - `status IN ('PENDING','PROCESSING')` — a COMPLETED / FAILED row must
 *     not block a new task for the same content (the queue stays re-runnable)
 *     and the 581-row re-enqueue of SA4E-467 (M9) inserts a NEW row while the
 *     previous one is FAILED — a full unique index would break it.
 */
export const BACKLOG_INDEX_STATEMENTS: readonly string[] = [
  `CREATE UNIQUE INDEX IF NOT EXISTS ${DEDUPE_INDEX_NAME}
     ON pending_tasks(entry_id, task_type, content_hash)
     WHERE content_hash <> '' AND status IN ('PENDING', 'PROCESSING')`,
  `CREATE INDEX IF NOT EXISTS ${NEXT_ATTEMPT_INDEX_NAME}
     ON pending_tasks(next_attempt_at)
     WHERE status = 'PENDING'`,
  `CREATE INDEX IF NOT EXISTS ${ERROR_CLASS_INDEX_NAME}
     ON pending_tasks(error_class, status)`,
];
