/**
 * SA4E-445 JJ14 — tag/citation handlers, split out of dispatchers/search.ts so
 * that file stays under the 200-line / 20-line-per-function gate.
 * Content is unchanged; `search.ts` re-exports both for the handler registry.
 */
import type { MemoryEngine } from '../engine/core.js';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import type { TagAnalyzerService } from '../llm/analyzer.js';
import pino from 'pino';

const logger = pino({ name: 'memory-tool-dispatcher' });

type Args = Record<string, unknown>;

/** SA4E-53: async findById + updateTags instead of sync db.prepare. */
function queueRetag(engine: MemoryEngine, tagAnalyzer: TagAnalyzerService, a: Args): string {
  const entryId = a.entry_id as number;
  if (!entryId) return 'Error: entry_id required';
  engine.findById(entryId).then(entry => {
    if (!entry) { logger.warn({ entryId }, '[Retag] Entry not found'); return; }
    tagAnalyzer.analyzeTags(entry.content).then(result => {
      if (result.appliedTags.length > 0) {
        engine.updateTags(entryId, result.appliedTags.join(','));
        logger.info({ entryId, tags: result.appliedTags.join(',') }, '[Retag] Entry');
      }
    }).catch(err => logger.error({ err }, `[Retag] Failed ${entryId}:`));
  }).catch(err => logger.error({ err }, `[Retag] Lookup failed ${entryId}:`));
  return `Retag queued for entry #${entryId} (async LLM)`;
}

/** SA4E-53: async adapter fetch + one throttled timer per entry. */
function queueRetagAll(engine: MemoryEngine, tagAnalyzer: TagAnalyzerService): string {
  engine.getAdapter().allAsync<{ id: number; content: string }>(
    'SELECT id, content FROM knowledge_entries ORDER BY id',
  ).then(entries => {
    let queued = 0;
    for (const entry of entries) {
      setTimeout(() => {
        tagAnalyzer.analyzeTags(entry.content).then(result => {
          if (result.appliedTags.length > 0) {
            engine.updateTags(entry.id, result.appliedTags.join(','));
            logger.info({ entryId: entry.id, tags: result.appliedTags.join(',') }, '[Retag ALL] Entry');
          }
        }).catch(err => logger.error({ err }, `[Retag ALL] Failed ${entry.id}:`));
      }, queued * 3000);
      queued++;
    }
    logger.info({ queued }, '[Retag ALL] Queued entries');
  }).catch(err => logger.error({ err }, '[Retag ALL] Failed to fetch entries'));
  return `Retag ALL queued (async)`;
}

export function handleTags(engine: MemoryEngine, tagAnalyzer: TagAnalyzerService | undefined, a: Args): string {
  const action = (a.action as string) || 'taxonomy';
  switch (action) {
    case 'create': return `Created tag ${a.tag}`;
    case 'tag': return a.entry_id ? `Tagged #${a.entry_id}` : 'Error: entry_id';
    case 'untag': return a.entry_id ? `Untagged #${a.entry_id}` : 'Error: entry_id';
    case 'search': return 'No results';
    case 'taxonomy': return '[]';
    case 'popular': return '[]';
    case 'entry_tags': return a.entry_id ? '[]' : 'Error: entry_id required';
    case 'retag':
      if (!tagAnalyzer) return 'Error: TagAnalyzer not initialized';
      return queueRetag(engine, tagAnalyzer, a);
    case 'retag_all':
      if (!tagAnalyzer) return 'Error: TagAnalyzer not initialized';
      return queueRetagAll(engine, tagAnalyzer);
    default: return `Unknown tags action: ${action}`;
  }
}

/**
 * SA4E-462 (TC-307/TC-803): the former static stub (`'[]'` / `'All cited'`)
 * is replaced by REAL citations-table reads/writes. Idempotent upsert on the
 * UNIQUE(entry_id, cited_by, context) constraint.
 */
export async function handleCitations(a: Args, db?: DatabaseAdapter): Promise<string> {
  if (!db) return 'Error: db adapter not available';
  const action = (a.action as string) || 'most_cited';
  switch (action) {
    case 'record': return recordCitation(a, db);
    case 'most_cited': return mostCited(a, db);
    case 'uncited': return uncited(db);
    default: return `Unknown citations action: ${action}`;
  }
}

/** action=record — persist one citation row (upsert, no duplicates). */
async function recordCitation(a: Args, db: DatabaseAdapter): Promise<string> {
  const entryId = Number(a.entry_id);
  if (!Number.isInteger(entryId) || entryId <= 0) return 'Error: entry_id required';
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

/** action=most_cited — real ranking from the citations table. */
async function mostCited(a: Args, db: DatabaseAdapter): Promise<string> {
  const limit = Number.isInteger(a.limit) ? Number(a.limit) : 10;
  const rows = await db.allAsync<{ entry_id: number; cites: number; distinct_cited_by: number }>(
    `SELECT entry_id, COUNT(*) AS cites, COUNT(DISTINCT cited_by) AS distinct_cited_by
       FROM citations GROUP BY entry_id ORDER BY cites DESC, entry_id ASC LIMIT ?`,
    [limit],
  );
  return JSON.stringify(rows);
}

/** action=uncited — entries with no citation row yet. */
async function uncited(db: DatabaseAdapter): Promise<string> {
  const rows = await db.allAsync<{ id: number; summary: string }>(
    `SELECT id, summary FROM knowledge_entries
      WHERE id NOT IN (SELECT DISTINCT entry_id FROM citations) LIMIT 50`,
  );
  return JSON.stringify(rows.map((r) => ({ entry_id: r.id, summary: r.summary })));
}