/** SA4E-79 (NEW-09) — the pending-enrichment WORK QUEUE behind `mem_search`.
 *
 * SA4E-445 JJ14: the queue is not a search result. Every caller used to get
 * 10 newest `pending` rows appended to the output, which is how this very
 * blueprint leaked into unrelated `pega/expression` searches and was pulled
 * into a worker's verifiedFacts. The block is now opt-in via
 * `include_pending: true`, and only the SA4E-79 enrichment client asks for it.
 */
import pino from 'pino';
import type { MemoryEngine } from '../engine/core.js';
import type { ScopeContext } from '../models.js';
import { WORKER_FINDING_TYPE, WORKER_TASK_TYPE } from '../search-filters.js';

const logger = pino({ name: 'memory-tool-dispatcher' });

/** Newest-first pending rows returned to an enrichment client (SA4E-79 NEW-09). */
export const PENDING_ENTRY_LIMIT = 10;

/** Marker line of the opt-in pending block. */
export const PENDING_HEADER = '--- Pending Entries (need enrichment) ---';

/** One row of the enrichment work queue. */
export interface PendingEntry { id: number; source: string | null; content: string }

/** SQL WHERE clause parts for pending entries query. */
function buildPendingWhere(scopeCtx: ScopeContext | undefined): { sql: string; params: unknown[] } {
  const where = [
    `enrichment_status = 'pending'`,
    'archived = 0',
    `(type IS NULL OR (type <> '${WORKER_FINDING_TYPE}' AND type <> '${WORKER_TASK_TYPE}'))`,
  ];
  const params: unknown[] = [];
  if (scopeCtx?.projectId) {
    where.push(`(project_id = ? OR scope = 'SHARED')`);
    params.push(scopeCtx.projectId);
  }
  return { sql: where.join(' AND '), params };
}

/** SA4E-79: newest pending entries for client-side enrichment, own project or SHARED. */
export async function queryPendingEntries(
  engine: MemoryEngine, scopeCtx: ScopeContext | undefined,
): Promise<PendingEntry[]> {
  try {
    const { sql, params } = buildPendingWhere(scopeCtx);
    const query = `SELECT id, source, content FROM knowledge_entries WHERE ${sql} ORDER BY created_at DESC LIMIT ${PENDING_ENTRY_LIMIT}`;
    return await engine.getAdapter().allAsync<PendingEntry>(query, params);
  } catch (err) {
    logger.warn({ err }, '[mem_search] Pending query failed (non-fatal)');
    return [];
  }
}

/** Render the opt-in pending block (empty string when the queue is empty). */
export function formatPendingBlock(entries: PendingEntry[]): string {
  if (entries.length === 0) return '';
  const lines = [PENDING_HEADER + '\n'];
  entries.forEach((pe, idx) => {
    const preview = pe.content.slice(0, 300).replace(/\n/g, ' ');
    lines.push(`[PENDING #${idx + 1}] ID: ${pe.id} | Source: ${pe.source || 'unknown'}`);
    lines.push(`  Content: ${preview}`);
    lines.push('');
  });
  return lines.join('\n');
}