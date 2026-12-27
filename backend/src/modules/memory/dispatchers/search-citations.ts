/**
 * SA4E-462 (TC-307/TC-803) — mem_citations handlers on the real `citations`
 * table. Every read/write is tenant-scoped: entries must be readable by the
 * caller (buildReadFilter on knowledge_entries); no scope context = fail closed.
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import type { ScopeContext } from '../models.js';
import type { ProjectContext } from '../ProjectContext.js';
import { buildReadFilter } from '../IsolationLayer.js';

type Args = Record<string, unknown>;
const DEFAULT_LIMIT = 10; // top-N for most_cited
const UNCITED_LIMIT = 50; // cap for uncited listing

/** Dispatch a mem_citations action for the caller's scope. */
export async function handleCitations(
  a: Args, db?: DatabaseAdapter, scopeCtx?: ScopeContext,
): Promise<string> {
  if (!db) return 'Error: db adapter not available';
  if (!scopeCtx) return 'Error: scope context required';
  const ctx = scopeCtx as unknown as ProjectContext;
  const action = (a.action as string) || 'most_cited';
  switch (action) {
    case 'record': return recordCitation(a, db, ctx);
    case 'most_cited': return mostCited(a, db, ctx);
    case 'uncited': return uncited(db, ctx);
    default: return `Unknown citations action: ${action}`;
  }
}

/** action=record — upsert one citation row, only for an entry the caller can read. */
async function recordCitation(a: Args, db: DatabaseAdapter, ctx: ProjectContext): Promise<string> {
  const entryId = Number(a.entry_id);
  if (!Number.isInteger(entryId) || entryId <= 0) return 'Error: entry_id required';
  const f = buildReadFilter(ctx, 'ke');
  const visible = await db.getAsync<{ id: number }>(
    `SELECT ke.id FROM knowledge_entries ke WHERE ke.id = ? AND ${f.clause}`,
    [entryId, ...f.params],
  );
  if (!visible) return `Not found: ${entryId}`;
  const citedBy = String(a.cited_by ?? 'unknown');
  const context = a.context === undefined || a.context === null ? null : String(a.context);
  await db.runAsync(
    `INSERT INTO citations (entry_id, cited_by, context) VALUES (?, ?, ?)
     ON CONFLICT (entry_id, cited_by, context) DO NOTHING`,
    [entryId, citedBy, context],
  );
  const row = await db.getAsync<{ cnt: number }>(
    'SELECT COUNT(*) AS cnt FROM citations WHERE entry_id = ? AND cited_by = ?',
    [entryId, citedBy],
  );
  return `Recorded citation for #${entryId} (rows: ${Number(row?.cnt ?? 0)})`;
}

/** action=most_cited — ranking limited to entries visible to the caller. */
async function mostCited(a: Args, db: DatabaseAdapter, ctx: ProjectContext): Promise<string> {
  const limit = Number.isInteger(a.limit) ? Number(a.limit) : DEFAULT_LIMIT;
  const f = buildReadFilter(ctx, 'ke');
  const rows = await db.allAsync<{ entry_id: number; cites: number; distinct_cited_by: number }>(
    `SELECT c.entry_id AS entry_id, COUNT(*) AS cites, COUNT(DISTINCT c.cited_by) AS distinct_cited_by
       FROM citations c JOIN knowledge_entries ke ON ke.id = c.entry_id
      WHERE ${f.clause}
      GROUP BY c.entry_id ORDER BY cites DESC, c.entry_id ASC LIMIT ?`,
    [...f.params, limit],
  );
  return JSON.stringify(rows);
}

/** action=uncited — visible entries with no citation row yet. */
async function uncited(db: DatabaseAdapter, ctx: ProjectContext): Promise<string> {
  const f = buildReadFilter(ctx, 'ke');
  const rows = await db.allAsync<{ id: number; summary: string }>(
    `SELECT ke.id, ke.summary FROM knowledge_entries ke
      WHERE ${f.clause} AND ke.id NOT IN (SELECT DISTINCT entry_id FROM citations) LIMIT ?`,
    [...f.params, UNCITED_LIMIT],
  );
  return JSON.stringify(rows.map((r) => ({ entry_id: r.id, summary: r.summary })));
}
