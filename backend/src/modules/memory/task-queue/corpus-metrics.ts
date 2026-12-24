/**
 * Corpus metrics — the READ-ONLY visibility report of the KB corpus — SA4E-468 (AC-B.6 / AC-B.7).
 *
 * Answers: how many entries per type, how many of them a default `mem_search`
 * can reach ("searchable"), and how many carry a usable vector. The searchable
 * definition is the one of the search filter: the types hidden from a search
 * without an explicit type (`DEFAULT_EXCLUDED_TYPES`: WORKER_FINDING,
 * WORKER_TASK) are NOT searchable. Zero writes; engine-aware (SQLite + PG).
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { DEFAULT_EXCLUDED_TYPES } from '../search-filters.js';

/** The options of a corpus snapshot. */
export interface CorpusMetricsOptions {
  /** The project scope — `null`/absent ⇒ every project. */
  projectId?: string | null;
}

/** The corpus snapshot. */
export interface CorpusMetrics {
  measuredAt: string;
  projectId: string | null;
  /** Live (non-archived) entries. */
  totalEntries: number;
  entriesByType: Record<string, number>;
  /** Entries a default search can return (the hidden types excluded). */
  searchableEntries: number;
  /** searchableEntries / totalEntries, 0 when the corpus is empty. */
  searchableRatio: number;
  /** Per type: its searchable flag — the explanation of the ratio. */
  hiddenTypes: readonly string[];
  /** Searchable vectors (`needs_reindex` false) of live entries. */
  vectorCount: number;
  /** vectorCount / searchableEntries, 0 when nothing is searchable. */
  vectorCoverage: number;
}

/** The type label of a NULL type (legacy rows). */
const NULL_TYPE_LABEL = '(null)';

/**
 * Collect the corpus snapshot — READ-ONLY.
 * @param db the adapter (SQLite or PostgreSQL)
 * @param options the project scope
 * @returns the measured snapshot
 */
export async function collectCorpusMetrics(
  db: DatabaseAdapter, options: CorpusMetricsOptions = {},
): Promise<CorpusMetrics> {
  const projectId = options.projectId ?? null;
  const entriesByType = await countEntriesByType(db, projectId);
  const totalEntries = sum(Object.values(entriesByType));
  const hidden = new Set<string>(DEFAULT_EXCLUDED_TYPES);
  const searchableEntries = sum(
    Object.entries(entriesByType).filter(([type]) => !hidden.has(type)).map(([, n]) => n),
  );
  const vectorCount = await countVectors(db, projectId);
  return {
    measuredAt: new Date().toISOString(),
    projectId,
    totalEntries,
    entriesByType,
    searchableEntries,
    searchableRatio: ratio(searchableEntries, totalEntries),
    hiddenTypes: [...hidden],
    vectorCount,
    vectorCoverage: ratio(vectorCount, searchableEntries),
  };
}

/** COUNT(*) GROUP BY type of the live entries. */
async function countEntriesByType(
  db: DatabaseAdapter, projectId: string | null,
): Promise<Record<string, number>> {
  const rows = await db.allAsync<{ type: string | null; cnt: number | string }>(
    `SELECT type, COUNT(*) AS cnt FROM knowledge_entries
      WHERE archived = 0 ${projectId ? 'AND project_id = ?' : ''} GROUP BY type`,
    projectId ? [projectId] : [],
  );
  const out: Record<string, number> = {};
  for (const row of rows) out[row.type ?? NULL_TYPE_LABEL] = Number(row.cnt);
  return out;
}

/** The searchable vectors of the live entries (`NOT needs_reindex` is valid on both engines). */
async function countVectors(db: DatabaseAdapter, projectId: string | null): Promise<number> {
  const row = await db.getAsync<{ cnt: number | string }>(
    `SELECT COUNT(*) AS cnt FROM knowledge_vectors v
       JOIN knowledge_entries e ON e.id = v.entry_id
      WHERE NOT v.needs_reindex AND e.archived = 0 ${projectId ? 'AND e.project_id = ?' : ''}`,
    projectId ? [projectId] : [],
  );
  return Number(row?.cnt ?? 0);
}

/** Sum of numbers. */
function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

/** A ratio rounded to 4 decimals; 0 when the denominator is 0. */
function ratio(part: number, whole: number): number {
  return whole === 0 ? 0 : Math.round((part / whole) * 10_000) / 10_000;
}
