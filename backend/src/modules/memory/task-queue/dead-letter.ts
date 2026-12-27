/**
 * Dead-letter contract — SA4E-468 (TDD §7.3, §10.1/§10.2, hotspot H-3).
 *
 * OWNED BY SA4E-468. SA4E-467 imports `markDeadLettered` from this module —
 * the dead-letter SQL exists exactly ONCE (TDD §10.7.4 H-3).
 *
 * The semantics (TDD §7.3.1):
 *  - the status STAYS 'FAILED' — `TaskStatus` has exactly 4 values (models.ts:13-18);
 *    a 5th status would silently break every stats query and every getStats consumer
 *  - the row is RETAINED for inspection — it is NEVER deleted
 *  - `dead_lettered_at` is the marker (the column already exists, migrations/003-pending-tasks.ts:51)
 *  - `error` keeps the raw error text; `error_class` stores the classification (TDD §4.5)
 *  - `next_attempt_at` is cleared — a dead-lettered task must never be re-queued by the backoff gate
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { DialectHelper } from '../../../database/dialect/DialectHelper.js';
import { TaskStatus } from './models.js';

/** What the caller must do with the task after the decision (TDD §4.1 `action`). */
export type DeadLetterAction = 'dead_letter' | 'retry_with_backoff' | 'requeue_after_fix';

/** The outcome of the pure dead-letter decision (TDD §4.1). */
export interface DeadLetterDecision {
  /** The materialised `error_class` value — one of the TDD §4.1 class names. */
  readonly errorClass: string;
  /** The action the caller must take with the task. */
  readonly action: DeadLetterAction;
  /** true ⇒ terminal ⇒ dead-letter the task now. */
  readonly terminal: boolean;
  /** A concrete, human-readable reason. */
  readonly reason: string;
}

/** One ordered classification rule — the FIRST match wins (TDD §4.3). */
interface DeadLetterRule {
  readonly cls: string;
  readonly test: (error: string) => boolean;
}

/** The ordered rule table (TDD §4.3 `RULES`). */
const RULES: readonly DeadLetterRule[] = [
  { cls: 'context_overflow', test: e => e.includes('maximum context length') || e.includes('context_length_exceeded') },
  { cls: 'invalid_utf8', test: e => e.includes('invalid byte sequence') || e.includes('0x00') },
  { cls: 'symbol_not_found', test: e => e.startsWith('symbol_not_found') },
  { cls: 'entry_not_found', test: e => e.startsWith('entry_not_found') },
  { cls: 'invalid_payload', test: e => e.startsWith('invalid_payload') },
  { cls: 'invalid_json', test: e => e.startsWith('invalid_json') },
  // SA4E-468 R7 (TDD §4.1/§4.3, F-m9): the duplicate-live resolution writes
  // `error = 'duplicate_live: …'`. The classifier reads the RAW error text, so
  // without this rule the moved rows would be classified as `unknown` when the
  // report reads them back — the evidence would contradict itself.
  { cls: 'duplicate_live', test: e => e.startsWith('duplicate_live') },
  { cls: 'auth', test: e => e.startsWith('llm_auth:') },
  { cls: 'budget', test: e => e.startsWith('budget_error:') },
  { cls: 'rate_limit', test: e => e.includes('429') || e.includes('rate_limit') },
  { cls: 'provider_5xx', test: e => /^OpenAI error: 5/.test(e) || e.includes('502 Bad Gateway') || e.includes('504 Gateway') },
  { cls: 'network', test: e => e.startsWith('fetch failed') || e.includes('ECONNRESET') || e.includes('socket hang up') },
  { cls: 'timeout', test: e => e === 'timeout' || e === 'llm_timeout' },
];

/** The action per class (TDD §4.3 `VERDICTS`). */
const ACTIONS: Readonly<Record<string, DeadLetterAction>> = {
  context_overflow: 'requeue_after_fix',
  invalid_utf8: 'dead_letter',
  symbol_not_found: 'dead_letter',
  entry_not_found: 'dead_letter',
  invalid_payload: 'dead_letter',
  invalid_json: 'dead_letter',
  duplicate_live: 'dead_letter',
  auth: 'dead_letter',
  budget: 'dead_letter',
  rate_limit: 'retry_with_backoff',
  provider_5xx: 'retry_with_backoff',
  network: 'retry_with_backoff',
  timeout: 'retry_with_backoff',
  unknown: 'retry_with_backoff',
};

/** The concrete reason per class (TDD §4.2, the last column). */
const REASONS: Readonly<Record<string, string>> = {
  context_overflow: 'the prompt exceeded the model context window (budget estimator under-estimated the token count)',
  invalid_utf8: 'the payload contains a NUL byte / invalid UTF-8 that PostgreSQL rejects',
  symbol_not_found: 'the symbols row no longer exists for that id',
  entry_not_found: 'the knowledge_entries row no longer exists for that id',
  invalid_payload: 'the payload does not match the schema',
  invalid_json: 'the payload is not valid JSON',
  duplicate_live: 'another live row already covers the same (entry_id, task_type, canonical payload) — the duplicate was resolved and the row was retained for inspection',
  auth: 'the provider credentials are invalid — an operator problem, not a data problem',
  budget: 'the map-reduce pipeline failed and the truncated single-shot also failed',
  rate_limit: 'the provider rate-limited the request',
  provider_5xx: 'the provider / its gateway failed (transient, provider-side)',
  network: 'the HTTP client could not reach the provider (transient)',
  timeout: 'the LLM call exceeded llmTimeout',
  unknown: 'unclassified — retried once, then retained for inspection',
};

/**
 * PURE — decide what must happen to a FAILED task.
 *
 * No DB access, no side effects: the decision is reproducible from the error
 * text alone, so the same input always yields the same verdict.
 *
 * NOTE (SA4E-468 slice C): `error-classifier.ts` becomes the owner of the full
 * classification and this function delegates to its `classifyError`. The
 * exported names below stay stable so SA4E-467 keeps compiling.
 */
export function decideDeadLetter(error: string | null | undefined): DeadLetterDecision {
  const text = error ?? '';
  const cls = RULES.find((rule) => rule.test(text))?.cls ?? 'unknown';
  const action = ACTIONS[cls] ?? 'retry_with_backoff';
  return {
    errorClass: cls,
    action,
    terminal: action === 'dead_letter',
    reason: REASONS[cls] ?? REASONS.unknown,
  };
}

/** The code of the typed error thrown when the dead-letter marker column is absent. */
export const DEAD_LETTER_MARKER_MISSING_CODE = 'DEAD_LETTER_MARKER_MISSING';

/**
 * Mark a task as dead-lettered: terminal, retained for inspection, excluded
 * from every retry path. The status stays FAILED (models.ts:13-18).
 *
 * THE SHARED CONTRACT (TDD §7.3.2, hotspot H-3) — SA4E-467 imports this function.
 *
 * The canonical SQL (TDD §7.3.2) is:
 *   UPDATE pending_tasks SET status = 'FAILED', error = ?, error_class = ?,
 *          dead_lettered_at = <now>, next_attempt_at = NULL WHERE id = ?
 *
 * Two deliberate adaptations to this codebase (documented deviations):
 *  1. `db.getDialect()` does not exist here — the timestamp expression comes
 *     from `DialectHelper` (the existing convention, PendingTaskRepositoryBase.ts:15).
 *  2. `error_class` + `next_attempt_at` only exist after the
 *     `009-pending-task-backlog` migration (SA4E-468 slice C). The columns that
 *     are present are written; the marker `dead_lettered_at` is MANDATORY and
 *     its absence fails closed — without it there is no dead-letter at all and
 *     the task would silently re-enter the retry path.
 */
export async function markDeadLettered(
  db: DatabaseAdapter, taskId: number, errorClass: string, error: string,
): Promise<void> {
  const dialect = new DialectHelper(db.getEngine());
  const columns = await readPendingTaskColumns(db, dialect);
  requireMarkerColumn(columns);
  const setClause = ['status = ?', 'error = ?'];
  const params: unknown[] = [TaskStatus.FAILED, error];
  if (columns.has('error_class')) { setClause.push('error_class = ?'); params.push(errorClass); }
  if (columns.has('next_attempt_at')) setClause.push('next_attempt_at = NULL');
  setClause.push(`dead_lettered_at = ${dialect.now()}`);
  params.push(taskId);
  await db.runAsync(`UPDATE pending_tasks SET ${setClause.join(', ')} WHERE id = ?`, params);
}

/** The columns that actually exist on `pending_tasks` in the live schema. */
async function readPendingTaskColumns(
  db: DatabaseAdapter, dialect: DialectHelper,
): Promise<Set<string>> {
  const rows = await db.allAsync<{ name: string }>(dialect.columnExistsQuery('pending_tasks'));
  return new Set(rows.map((row) => row.name));
}

/**
 * Fail closed: without the marker column there is no dead-letter at all, and
 * the task would silently re-enter the retry path.
 */
function requireMarkerColumn(columns: Set<string>): void {
  if (!columns.has('dead_lettered_at')) {
    throw new DeadLetterMarkerMissingError(
      'dead_letter: pending_tasks.dead_lettered_at is missing — apply the pending_tasks migrations before dead-lettering',
    );
  }
}

/** The typed "marker column missing" error — the ONLY dead-letter failure the fail-soft paths tolerate. */
export class DeadLetterMarkerMissingError extends Error {
  readonly code = DEAD_LETTER_MARKER_MISSING_CODE;
  constructor(message: string) {
    super(message);
    this.name = 'DeadLetterMarkerMissingError';
  }
}
