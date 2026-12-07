/**
 * SA4E-445 JJ14 — tag/citation handlers, split out of dispatchers/search.ts so
 * that file stays under the 200-line / 20-line-per-function gate.
 * Content is unchanged; `search.ts` re-exports both for the handler registry.
 */
import type { MemoryEngine } from '../engine/core.js';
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

export function handleCitations(a: Args): string {
  const action = (a.action as string) || 'most_cited';
  switch (action) {
    case 'record': return a.entry_id ? `Recorded citation for #${a.entry_id}` : 'Error: entry_id';
    case 'most_cited': return '[]';
    case 'uncited': return 'All cited';
    default: return `Unknown citations action: ${action}`;
  }
}