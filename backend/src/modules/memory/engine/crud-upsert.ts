/**
 * SA4E-481: NULL-safe upsert helper for `knowledge_entries` keyed on `(project_id, ref_name, source)`.
 * Extracted from `engine/crud.ts` to keep `crud.ts` under the 200-line limit.
 * Implements ADR-02 (PostgreSQL `COALESCE` / `IS NOT DISTINCT FROM`, SQLite `IS` inside `transactionAsync()`).
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { emptyToNull, normalizeRefName } from '../../../shared/git-ref-normalizer.js';
import type { KnowledgeEntry } from '../models.js';

export type InsertEntryInput = Partial<KnowledgeEntry> & {
  project_id?: string | null;
  ref_name?: string | null;
};

/** Normalize insert parameters (`project_id` / `ref_name` empty strings coerced to `null`). */
function buildParams(entry: InsertEntryInput): {
  projectId: string | null; refName: string | null; hasSource: boolean; params: unknown[];
} {
  const projectId = emptyToNull(entry.project_id ?? null);
  const refName = normalizeRefName(entry.ref_name ?? null);
  const hasSource = entry.source != null && entry.source.length > 0;
  const params = [
    entry.content, entry.summary, entry.type,
    entry.tier ?? 'WORKING', entry.scope ?? 'USER',
    entry.user_id ?? null, projectId,
    entry.source ?? null, entry.source_ref ?? null, refName,
    entry.tags ?? '', entry.confidence ?? 1.0,
    entry.agent_name ?? null, entry.owner ?? null,
  ];
  return { projectId, refName, hasSource, params };
}

/** Insert a brand-new row into `knowledge_entries`. */
async function insertFreshRow(adapter: DatabaseAdapter, params: unknown[]): Promise<number> {
  if (adapter.getEngine() === 'postgresql') {
    const row = await adapter.getAsync<{ id: number }>(
      `INSERT INTO knowledge_entries
       (content, summary, type, tier, scope, user_id, project_id, source, source_ref, ref_name, tags, confidence, agent_name, owner)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       RETURNING id`,
      params,
    );
    return row?.id ?? 0;
  }
  const result = await adapter.runAsync(
    `INSERT INTO knowledge_entries
     (content, summary, type, tier, scope, user_id, project_id, source, source_ref, ref_name, tags, confidence, agent_name, owner)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    params,
  );
  return result.lastInsertRowid as number;
}

/** Update an existing row matched by NULL-safe `(project_id, ref_name, source)`. */
async function updateExistingRow(
  adapter: DatabaseAdapter, id: number, entry: InsertEntryInput, refName: string | null,
): Promise<number> {
  const isPg = adapter.getEngine() === 'postgresql';
  const nowSql = isPg ? 'NOW()' : "datetime('now')";
  await adapter.runAsync(
    `UPDATE knowledge_entries SET
       content = ?, summary = ?, type = ?, tier = ?, scope = ?, ref_name = ?,
       tags = ?, confidence = ?, agent_name = ?, owner = ?, updated_at = ${nowSql}
     WHERE id = ?`,
    [
      entry.content, entry.summary, entry.type,
      entry.tier ?? 'WORKING', entry.scope ?? 'USER', refName,
      entry.tags ?? '', entry.confidence ?? 1.0,
      entry.agent_name ?? null, entry.owner ?? null, id,
    ],
  );
  return id;
}

/** NULL-safe upsert inside `transactionAsync()` (ADR-02). */
export async function upsertKnowledgeEntry(adapter: DatabaseAdapter, entry: InsertEntryInput): Promise<number> {
  const { projectId, refName, hasSource, params } = buildParams(entry);
  if (!hasSource) return insertFreshRow(adapter, params);
  return adapter.transactionAsync(async () => {
    const isPg = adapter.getEngine() === 'postgresql';
    const lookupSql = isPg
      ? `SELECT id FROM knowledge_entries WHERE source = ? AND project_id IS NOT DISTINCT FROM ? AND ref_name IS NOT DISTINCT FROM ? FOR UPDATE`
      : `SELECT id FROM knowledge_entries WHERE source = ? AND project_id IS ? AND ref_name IS ?`;
    const existing = await adapter.getAsync<{ id: number }>(lookupSql, [entry.source, projectId, refName]);
    if (existing) return updateExistingRow(adapter, existing.id, entry, refName);
    return insertFreshRow(adapter, params);
  });
}
