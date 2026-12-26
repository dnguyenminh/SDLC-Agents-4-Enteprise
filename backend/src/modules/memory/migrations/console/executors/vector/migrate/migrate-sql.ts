/**
 * SA4E-467 / SA4E-479 — SQL of the stale re-enqueue (recipe A, RA-1 … RA-4).
 * `left(coalesce(summary,'') || ' ' || coalesce(content,''), 4000)` is the SQL form of
 * `buildEmbeddingText` under every NULL combination; the CTE computes the text ONCE so
 * `pending_tasks.content_hash` is by construction `sha256(payload.text)`.
 */

/** The canonical recipe A in its SQL form (RA-2). */
export const RECIPE_A_SQL = "left(coalesce(e.summary, '') || ' ' || coalesce(e.content, ''), 4000)";

/** The re-enqueue statement; `limited` adds `LIMIT $1`. */
export function REQUEUE_STALE_SQL(limited: boolean): string {
  return `WITH stale AS (
       SELECT v.entry_id, ${RECIPE_A_SQL} AS embedding_text
         FROM knowledge_vectors v
         JOIN knowledge_entries e ON e.id = v.entry_id
        WHERE v.needs_reindex = TRUE
          AND NOT EXISTS (
            SELECT 1 FROM pending_tasks t
             WHERE t.task_type = 'VECTOR_EMBEDDING'
               AND t.entry_id = v.entry_id
               AND t.status IN ('PENDING', 'PROCESSING'))
     )
     INSERT INTO pending_tasks (task_type, entry_id, status, payload, retry_count, max_retries, priority, content_hash)
     SELECT 'VECTOR_EMBEDDING', s.entry_id, 'PENDING',
            json_build_object('entry_id', s.entry_id, 'text', s.embedding_text)::text,
            0, 3, 0,
            encode(sha256(convert_to(s.embedding_text, 'UTF8')), 'hex')
       FROM stale s
      ${limited ? 'LIMIT $1' : ''}`;
}
