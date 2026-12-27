/**
 * SA4E-474 — QualityScoreWriter: loads the real signals of one entry, scores them and upserts
 * `quality_scores` + `knowledge_entries.quality_score` (what the promotion rules read).
 * Reuses OutcomeService for outcome stats. Errors propagate: the caller decides (no silent catch).
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { OutcomeService } from '../evolution/OutcomeService.js';
import { computeDimensions, totalScore } from './QualityScorer.js';
import { QualityDimensionsSchema, type QualityResult, type QualitySignals } from './models/SelfLearning.js';

const DAY_MS = 86_400_000;

interface EntryRow { access_count: number | null; created_at: string; content: string | null }

/** Read the signals of an entry; null when the entry does not exist. */
export async function loadSignals(db: DatabaseAdapter, entryId: number): Promise<QualitySignals | null> {
  const row = await db.getAsync<EntryRow>(
    'SELECT access_count, created_at, content FROM knowledge_entries WHERE id = ?', [entryId]);
  if (!row) return null;
  const cites = await db.getAsync<{ c: number | string; d: number | string }>(
    'SELECT COUNT(*) AS c, COUNT(DISTINCT cited_by) AS d FROM citations WHERE entry_id = ?', [entryId]);
  const stats = await new OutcomeService(db).getStats(entryId);
  const created = Date.parse(row.created_at.includes('T') ? row.created_at : `${row.created_at.replace(' ', 'T')}Z`);
  return {
    citations: Number(cites?.c ?? 0), distinctCitedBy: Number(cites?.d ?? 0),
    successes: stats.successes, outcomes: stats.total, accessCount: Number(row.access_count ?? 0),
    ageDays: Number.isFinite(created) ? (Date.now() - created) / DAY_MS : 0,
    contentChars: (row.content ?? '').length,
  };
}

/**
 * Score one entry and persist it. Dimensions are zod-validated before the write.
 * @returns the result, or null when the entry does not exist.
 */
export async function scoreEntry(db: DatabaseAdapter, entryId: number): Promise<QualityResult | null> {
  const signals = await loadSignals(db, entryId);
  if (!signals) return null;
  const dimensions = QualityDimensionsSchema.parse(computeDimensions(signals));
  const total = totalScore(dimensions);
  await db.runAsync(
    `INSERT INTO quality_scores (entry_id, total_score, dimensions) VALUES (?, ?, ?)
     ON CONFLICT (entry_id) DO UPDATE SET total_score = EXCLUDED.total_score,
       dimensions = EXCLUDED.dimensions, scored_at = ${db.getEngine() === 'sqlite' ? "datetime('now')" : 'NOW()'}`,
    [entryId, total, JSON.stringify(dimensions)]);
  await db.runAsync('UPDATE knowledge_entries SET quality_score = ? WHERE id = ?', [total, entryId]);
  return { entryId, totalScore: total, dimensions };
}
